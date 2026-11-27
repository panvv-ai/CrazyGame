from __future__ import annotations

import asyncio
from zoneinfo import ZoneInfo

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from src.crazygame.services.alert_service import AlertScanner, DeliveryWorker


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

    scheduler.add_job(
        scan_alerts,
        "interval",
        seconds=30,
        id="scan_alerts",
        max_instances=1,
        coalesce=True,
        replace_existing=True,
    )
    return scheduler
