from __future__ import annotations

import asyncio
import logging
from datetime import datetime
from threading import RLock
from zoneinfo import ZoneInfo

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from src.crazygame.core.calendar import is_trading_day
from src.crazygame.domain.models import AppSetting
from src.crazygame.services.ai import resolve_runtime_ai_client
from src.crazygame.services.alert_service import AlertScanner, DeliveryWorker
from src.crazygame.services.portfolio_report import PortfolioReportService
from src.crazygame.services.portfolio_service import PortfolioService
from src.crazygame.services.report_delivery import dispatch_report

logger = logging.getLogger(__name__)
_REPORT_LOCK = RLock()


def _language(session_factory) -> str:
    with session_factory() as db:
        row = db.get(AppSetting, "language")
        return row.value if row is not None and row.value else "zh-CN"


def _generate_portfolio_reports(app, *, now: datetime | None = None) -> list[dict]:
    config = app.state.config
    timezone = ZoneInfo(config.app_timezone)
    today = (now or datetime.now(timezone)).date()
    if not is_trading_day("CN", today):
        return []

    ai = resolve_runtime_ai_client(
        session_factory=app.state.session_factory,
        secret_box=app.state.secret_box,
        fallback_base_url=config.ai_base_url,
        fallback_api_key=config.ai_api_key,
        fallback_model=config.ai_model,
        fallback_vision_model=config.ai_vision_model,
        runtime_client=app.state.ai,
    )
    service = PortfolioReportService(
        session_factory=app.state.session_factory,
        portfolio_service=PortfolioService(
            session_factory=app.state.session_factory,
            quote_service=app.state.quote_service,
            report_time=f"{config.portfolio_report_hour:02d}:{config.portfolio_report_minute:02d}",
        ),
        ai_client=ai,
    )
    results = service.generate_all(today, language=_language(app.state.session_factory))

    for result in results:
        if result.get("status") != "success":
            continue
        report_id = result.get("id")
        if report_id is None:
            continue
        try:
            result["delivery"] = dispatch_report(
                session_factory=app.state.session_factory,
                secret_box=app.state.secret_box,
                sender=app.state.notification_sender,
                report_id=report_id,
                portfolio_id=result["portfolio_id"],
                trade_date=result["trade_date"],
                content_markdown=result.get("content_markdown", ""),
                payload=result.get("payload") or {},
            )
        except Exception as error:
            logger.exception(
                "report dispatch failed for portfolio %s",
                result.get("portfolio_id"),
            )
            result["delivery"] = {
                "in_app": False,
                "push_enabled": False,
                "deliveries": [],
                "error": str(error),
            }
    return results


def generate_portfolio_reports(app, *, now: datetime | None = None) -> list[dict]:
    """生成当日已订阅组合的日报并幂等通知；串行化避免定时与补跑重叠。"""
    with _REPORT_LOCK:
        return _generate_portfolio_reports(app, now=now)


def catch_up_daily_reports(app, *, now: datetime | None = None) -> None:
    """启动时补跑当天日报；只补当天，不补历史。"""
    config = app.state.config
    timezone = ZoneInfo(config.app_timezone)
    current = now or datetime.now(timezone)
    report_at = current.replace(
        hour=config.portfolio_report_hour,
        minute=config.portfolio_report_minute,
        second=0,
        microsecond=0,
    )
    if current < report_at:
        return
    if not is_trading_day("CN", current.date()):
        return
    try:
        generate_portfolio_reports(app, now=current)
    except Exception:
        logger.exception("daily report catch-up failed")


def build_scheduler(app) -> AsyncIOScheduler:
    """构建后台调度器；同步数据库与行情调用一律放到线程里执行。"""
    config = app.state.config
    scheduler = AsyncIOScheduler(timezone=ZoneInfo(config.app_timezone))

    async def scan_alerts():
        """定时扫描提醒并立即尝试投递新生成的消息。"""
        scanner = AlertScanner(
            session_factory=app.state.session_factory,
            quote_service=app.state.quote_service,
            secret_box=app.state.secret_box,
        )
        worker = DeliveryWorker(
            session_factory=app.state.session_factory,
            secret_box=app.state.secret_box,
            sender=app.state.notification_sender,
        )
        await asyncio.to_thread(scanner.scan_once)
        await asyncio.to_thread(worker.drain)

    async def build_reports():
        await asyncio.to_thread(generate_portfolio_reports, app)

    scheduler.add_job(
        scan_alerts,
        "interval",
        seconds=30,
        id="scan_alerts",
        max_instances=1,
        coalesce=True,
        replace_existing=True,
    )
    scheduler.add_job(
        build_reports,
        "cron",
        day_of_week="mon-fri",
        hour=config.portfolio_report_hour,
        minute=config.portfolio_report_minute,
        id="portfolio_report",
        max_instances=1,
        replace_existing=True,
        misfire_grace_time=300,
    )
    retry_hour = config.portfolio_report_hour
    retry_minute = config.portfolio_report_minute + 8
    if retry_minute >= 60:
        retry_hour += 1
        retry_minute -= 60
    scheduler.add_job(
        build_reports,
        "cron",
        day_of_week="mon-fri",
        hour=retry_hour,
        minute=retry_minute,
        id="portfolio_report_retry",
        max_instances=1,
        replace_existing=True,
        misfire_grace_time=300,
    )
    return scheduler
