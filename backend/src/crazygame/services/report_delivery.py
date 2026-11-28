from __future__ import annotations

import json

from sqlalchemy import select

from src.crazygame.domain.models import AppSetting, InboxMessage, NotifyChannel


def read_daily_review_settings(session_factory) -> dict:
    """读取日报推送设置；缺省时写入应用内、不推送外部渠道。"""
    with session_factory() as db:
        row = db.get(AppSetting, "daily_review")
        value = {}
        if row is not None and row.value:
            try:
                parsed = json.loads(row.value)
            except json.JSONDecodeError:
                parsed = {}
            if isinstance(parsed, dict):
                value = parsed
    channel_ids = [
        int(item) for item in value.get("channel_ids", []) if isinstance(item, int)
    ]
    return {"in_app": bool(value.get("in_app", True)), "channel_ids": channel_ids}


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


def publish_report(
    *,
    session_factory,
    secret_box,
    sender,
    portfolio_id: int,
    portfolio_name: str,
    trade_date: str,
    content_markdown: str,
    payload: dict,
) -> dict:
    """把日报投递到应用内消息中心与设置里选中的外部渠道。"""
    settings = read_daily_review_settings(session_factory)
    title = f"{portfolio_name} · {trade_date} 日报"
    if settings["in_app"]:
        with session_factory() as db:
            db.add(
                InboxMessage(
                    kind="report",
                    title=title,
                    summary=(
                        f"今日 {payload.get('day_pnl', 0):+.2f}"
                        f"（{(payload.get('day_pnl_pct') or 0):+.2f}%），"
                        f"连续正收益 {payload.get('streak', 0)} 天"
                    ),
                    body=content_markdown,
                    ref_kind="portfolio",
                    ref_id=portfolio_id,
                )
            )
            db.commit()
    deliveries = deliver_report(
        session_factory=session_factory,
        secret_box=secret_box,
        sender=sender,
        title=title,
        content=content_markdown,
        channel_ids=settings["channel_ids"],
    )
    return {"title": title, "in_app": settings["in_app"], "deliveries": deliveries}
