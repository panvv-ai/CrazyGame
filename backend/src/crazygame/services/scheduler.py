from __future__ import annotations

import asyncio
import json
from datetime import datetime
from zoneinfo import ZoneInfo

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from src.crazygame.core.calendar import is_trading_day
from src.crazygame.domain.models import AppSetting, InboxMessage, Portfolio
from src.crazygame.services.ai import resolve_runtime_ai_client
from src.crazygame.services.alert_service import AlertScanner, DeliveryWorker
from src.crazygame.services.portfolio_report import PortfolioReportService
from src.crazygame.services.portfolio_service import PortfolioService


def _language(session_factory) -> str:
    with session_factory() as db:
        row = db.get(AppSetting, "language")
        return row.value if row is not None and row.value else "zh-CN"


def _daily_reports_enabled(session_factory) -> bool:
    with session_factory() as db:
        row = db.get(AppSetting, "daily_review")
        if row is None or not row.value:
            return True
        try:
            return bool(json.loads(row.value).get("enabled", True))
        except (json.JSONDecodeError, AttributeError):
            return True


def generate_portfolio_reports(app, *, now: datetime | None = None) -> list[dict]:
    """生成当日全部已订阅组合的日报，并为每份成功日报写一条未读消息。"""
    config = app.state.config
    timezone = ZoneInfo(config.app_timezone)
    today = (now or datetime.now(timezone)).date()
    if not _daily_reports_enabled(app.state.session_factory):
        return []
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
        ),
        ai_client=ai,
    )
    results = service.generate_all(today, language=_language(app.state.session_factory))

    for result in results:
        if result.get("status") != "success" or result.get("cached"):
            continue
        payload = result.get("payload") or {}
        with app.state.session_factory() as db:
            portfolio = db.get(Portfolio, result["portfolio_id"])
            name = portfolio.name if portfolio is not None else "组合"
            db.add(
                InboxMessage(
                    kind="report",
                    title=f"{name} · {result['trade_date']} 日报",
                    summary=(
                        f"今日 {payload.get('day_pnl', 0):+.2f}"
                        f"（{(payload.get('day_pnl_pct') or 0):+.2f}%），"
                        f"连续正收益 {payload.get('streak', 0)} 天"
                    ),
                    body=result.get("content_markdown", ""),
                    ref_kind="portfolio",
                    ref_id=result["portfolio_id"],
                )
            )
            db.commit()
    return results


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
