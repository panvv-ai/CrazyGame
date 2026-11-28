from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select

from src.crazygame.api.dependencies import get_session
from src.crazygame.core.secrets import mask_config
from src.crazygame.domain.models import AlertRule, NotifyChannel, Portfolio

router = APIRouter()
SUPPORTED_TYPES = {"feishu", "aliyun_sms"}
MASKED = "••••••••"


class ChannelPayload(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    type: str
    config: dict = {}
    enabled: bool = True


class ChannelUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    config: dict | None = None
    enabled: bool | None = None


class ChannelTestPayload(BaseModel):
    type: str
    config: dict = {}


def channel_dict(row: NotifyChannel, secret_box) -> dict:
    try:
        config = json.loads(secret_box.decrypt(row.config_encrypted))
    except Exception:
        config = {}
    return {
        "id": row.id,
        "name": row.name,
        "type": row.type,
        "config": mask_config(config),
        "enabled": row.enabled,
    }


@router.get("")
def list_channels(request: Request, db=Depends(get_session)):
    rows = db.scalars(select(NotifyChannel).order_by(NotifyChannel.id)).all()
    return {"items": [channel_dict(row, request.app.state.secret_box) for row in rows]}


@router.post("", status_code=201)
def create_channel(payload: ChannelPayload, request: Request, db=Depends(get_session)):
    if payload.type not in SUPPORTED_TYPES:
        raise HTTPException(400, "unsupported channel type")
    encrypted = request.app.state.secret_box.encrypt(
        json.dumps(payload.config, ensure_ascii=False)
    )
    row = NotifyChannel(
        name=payload.name,
        type=payload.type,
        config_encrypted=encrypted,
        enabled=payload.enabled,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return channel_dict(row, request.app.state.secret_box)


@router.put("/{channel_id}")
def update_channel(
    channel_id: int,
    payload: ChannelUpdate,
    request: Request,
    db=Depends(get_session),
):
    row = db.get(NotifyChannel, channel_id)
    if row is None:
        raise HTTPException(404, "channel not found")
    secret_box = request.app.state.secret_box
    if payload.name is not None:
        row.name = payload.name
    if payload.enabled is not None:
        row.enabled = payload.enabled
    if payload.config is not None:
        try:
            current = json.loads(secret_box.decrypt(row.config_encrypted))
        except Exception:
            current = {}
        merged = dict(current)
        for key, value in payload.config.items():
            if value == MASKED:
                continue
            merged[key] = value
        row.config_encrypted = secret_box.encrypt(
            json.dumps(merged, ensure_ascii=False)
        )
    db.commit()
    db.refresh(row)
    return channel_dict(row, secret_box)


@router.delete("/{channel_id}")
def delete_channel(channel_id: int, db=Depends(get_session)):
    row = db.get(NotifyChannel, channel_id)
    if row is None:
        raise HTTPException(404, "channel not found")
    references = _channel_references(db, channel_id)
    if references:
        raise HTTPException(
            409,
            detail={
                "code": "channel_in_use",
                "count": len(references),
                "references": references,
            },
        )
    db.delete(row)
    db.commit()
    return {"ok": True}


def _channel_references(db, channel_id: int) -> list[dict]:
    """列出仍引用该渠道的提醒和组合订阅。"""
    references: list[dict] = []
    for rule in db.scalars(select(AlertRule)).all():
        if channel_id in _json_ids(rule.channel_ids):
            references.append({"kind": "alert", "id": rule.id})
    for portfolio in db.scalars(select(Portfolio)).all():
        if channel_id in _json_ids(portfolio.report_push_channel_ids):
            references.append({"kind": "portfolio", "id": portfolio.id})
    return references


def _json_ids(value: str | None) -> list[int]:
    try:
        items = json.loads(value or "[]")
    except (TypeError, ValueError):
        return []
    if not isinstance(items, list):
        return []
    return [int(item) for item in items if isinstance(item, int)]


@router.post("/test")
def test_channel_config(payload: ChannelTestPayload, request: Request):
    if payload.type not in SUPPORTED_TYPES:
        raise HTTPException(400, "unsupported channel type")
    _send_test_notification(
        request.app.state.notification_sender,
        payload.type,
        payload.config,
    )
    return {"ok": True}


@router.post("/{channel_id}/test")
def test_channel(channel_id: int, request: Request, db=Depends(get_session)):
    row = db.get(NotifyChannel, channel_id)
    if row is None:
        raise HTTPException(404, "channel not found")
    try:
        config = json.loads(request.app.state.secret_box.decrypt(row.config_encrypted))
        _send_test_notification(
            request.app.state.notification_sender,
            row.type,
            config,
        )
    except Exception as exc:
        raise HTTPException(502, f"channel test failed: {exc}") from exc
    return {"ok": True}


def _send_test_notification(sender, channel_type: str, config: dict) -> None:
    ok = sender.send(
        channel_type,
        config,
        "测试通知 · CrazyGame",
        "这是一条测试消息。收到即表示通知渠道配置可用。",
    )
    if not ok:
        raise HTTPException(502, "channel test failed")

