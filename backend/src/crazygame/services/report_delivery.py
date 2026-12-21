from __future__ import annotations

import json
from datetime import date

from sqlalchemy import select

from src.crazygame.domain.models import (
    InboxMessage,
    NotifyChannel,
    Portfolio,
    PortfolioReport,
    utc_now,
)


def _channel_ids(value: str | None) -> list[int]:
    try:
        items = json.loads(value or "[]")
    except (TypeError, ValueError):
        return []
    if not isinstance(items, list):
        return []
    return [int(item) for item in items if isinstance(item, int)]


def should_push_report(portfolio: Portfolio, trade_date: date) -> bool:
    """判断组合当天生成的日报是否应该推送外部渠道。"""
    if not portfolio.report_push_enabled:
        return False
    if not _channel_ids(portfolio.report_push_channel_ids):
        return False
    if not portfolio.report_last_pushed_on:
        return True
    try:
        last_pushed = date.fromisoformat(portfolio.report_last_pushed_on)
    except ValueError:
        return True
    return (trade_date - last_pushed).days >= (
        portfolio.report_push_frequency_days or 1
    )


def deliver_report(
    *,
    session_factory,
    secret_box,
    sender,
    title: str,
    content: str,
    channel_ids: list[int],
) -> list[dict]:
    """把同一份日报推送到选中的通知渠道；单个渠道失败不影响其它渠道。"""
    if not channel_ids:
        return []
    with session_factory() as db:
        channels = db.scalars(
            select(NotifyChannel).where(
                NotifyChannel.id.in_(channel_ids),
                NotifyChannel.enabled.is_(True),
            )
        ).all()
        targets = [
            (channel.id, channel.name, channel.type, channel.config_encrypted)
            for channel in channels
        ]
    missing = [item for item in channel_ids if item not in {t[0] for t in targets}]
    results = [
        {"channel_id": item, "name": "", "ok": False, "error": "channel_unavailable"}
        for item in missing
    ]
    for channel_id, name, channel_type, encrypted in targets:
        try:
            config = json.loads(secret_box.decrypt(encrypted))
            ok = sender.send(channel_type, config, title, content)
        except Exception as error:
            results.append(
                {
                    "channel_id": channel_id,
                    "name": name,
                    "ok": False,
                    "error": str(error) or error.__class__.__name__,
                }
            )
            continue
        results.append(
            {
                "channel_id": channel_id,
                "name": name,
                "ok": bool(ok),
                "error": "" if ok else "send_rejected",
            }
        )
    return results


def dispatch_report(
    *,
    session_factory,
    secret_box,
    sender,
    report_id: int,
    portfolio_id: int,
    trade_date: str,
    content_markdown: str,
    payload: dict,
    force_notify: bool = False,
) -> dict:
    """写当天应用内消息（幂等），再按组合配置决定是否推送外部渠道。

    `PortfolioReport.notified_at` 与 InboxMessage 在同一事务写入，保证手动提前
    生成、定时任务、重试和启动补跑都不会重复写消息。当 `force_notify=True`（用户
    主动点击刷新日报）且组合已订阅时，原地覆盖当天站内信并按已配置的推送渠道重发。
    """
    with session_factory() as db:
        report = db.get(PortfolioReport, report_id)
        portfolio = db.get(Portfolio, portfolio_id)
        if report is None or portfolio is None:
            return {
                "in_app": False,
                "push_enabled": False,
                "deliveries": [],
                "error": "report_missing",
            }
        title = f"{portfolio.name} · {trade_date} 日报"
        if force_notify and not portfolio.report_subscribed:
            return {
                "title": title,
                "in_app": False,
                "push_enabled": False,
                "deliveries": [],
                "skipped": True,
            }
        if not force_notify and report.notified_at is not None:
            return {
                "title": title,
                "in_app": True,
                "push_enabled": False,
                "deliveries": [],
                "skipped": True,
            }

        summary = (
            f"今日 {payload.get('day_pnl', 0):+.2f}"
            f"（{(payload.get('day_pnl_pct') or 0):+.2f}%），"
            f"连续正收益 {payload.get('streak', 0)} 天"
        )
        existing_msg = (
            db.scalar(
                select(InboxMessage)
                .where(
                    InboxMessage.kind == "report",
                    InboxMessage.ref_kind == "portfolio",
                    InboxMessage.ref_id == portfolio_id,
                    InboxMessage.title == title,
                )
                .order_by(InboxMessage.id.desc())
            )
            if force_notify
            else None
        )
        if existing_msg is not None:
            existing_msg.summary = summary
            existing_msg.body = content_markdown
            existing_msg.read_at = None
            existing_msg.created_at = utc_now()
        else:
            db.add(
                InboxMessage(
                    kind="report",
                    title=title,
                    summary=summary,
                    body=content_markdown,
                    ref_kind="portfolio",
                    ref_id=portfolio_id,
                )
            )
        report.notified_at = utc_now()
        try:
            trade_day = date.fromisoformat(trade_date)
        except ValueError:
            trade_day = None
        channel_ids = _channel_ids(portfolio.report_push_channel_ids)
        if force_notify:
            push_enabled = bool(portfolio.report_push_enabled and channel_ids)
        else:
            push_enabled = bool(trade_day) and should_push_report(portfolio, trade_day)
        db.commit()

    deliveries = (
        deliver_report(
            session_factory=session_factory,
            secret_box=secret_box,
            sender=sender,
            title=title,
            content=content_markdown,
            channel_ids=channel_ids,
        )
        if push_enabled
        else []
    )
    if any(item["ok"] for item in deliveries):
        with session_factory() as db:
            portfolio = db.get(Portfolio, portfolio_id)
            if portfolio is not None:
                portfolio.report_last_pushed_on = trade_date
                db.commit()

    return {
        "title": title,
        "in_app": True,
        "push_enabled": push_enabled,
        "deliveries": deliveries,
    }
