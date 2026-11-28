from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy import func, select

from src.crazygame.domain.models import InboxMessage, NotifyChannel
from src.crazygame.services.report_delivery import publish_report
from support import make_client, quote, seed_instruments


class FakeSender:
    """记录每次推送，不访问网络。"""

    def __init__(self, ok: bool = True):
        self.calls: list[dict] = []
        self.ok = ok

    def send(self, channel_type, config, title, content, context=None):
        self.calls.append(
            {
                "type": channel_type,
                "config": config,
                "title": title,
                "content": content,
            }
        )
        return self.ok


def add_channel(client, **overrides) -> int:
    payload = {
        "name": "飞书",
        "type": "feishu",
        "config": {"webhook_url": "https://example.com/hook"},
        "enabled": True,
    }
    payload.update(overrides)
    response = client.post("/api/channels", json=payload)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def set_review_settings(client, *, channel_ids, in_app=True) -> dict:
    response = client.put(
        "/api/settings",
        json={
            "language": "zh-CN",
            "daily_review_channel_ids": channel_ids,
            "daily_review_in_app": in_app,
            "daily_review_enabled": True,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def publish(client, sender, portfolio_id: int = 1) -> dict:
    return publish_report(
        session_factory=client.app.state.session_factory,
        secret_box=client.app.state.secret_box,
        sender=sender,
        portfolio_id=portfolio_id,
        portfolio_name="我的持仓",
        trade_date="2026-11-28",
        content_markdown="## 复盘\n\n- 集中度很高",
        payload={"day_pnl": 12.5, "day_pnl_pct": 1.2, "streak": 3},
    )


def inbox_count(client) -> int:
    with client.app.state.session_factory() as db:
        return int(
            db.scalar(select(func.count()).select_from(InboxMessage)) or 0
        )


def test_review_settings_default_to_in_app_only(tmp_path: Path):
    client = make_client(tmp_path)
    body = client.get("/api/settings").json()
    assert body["daily_review_in_app"] is True
    assert body["daily_review_channel_ids"] == []


def test_settings_round_trip_in_app_flag(tmp_path: Path):
    client = make_client(tmp_path)
    set_review_settings(client, channel_ids=[3], in_app=False)
    body = client.get("/api/settings").json()
    assert body["daily_review_in_app"] is False
    assert body["daily_review_channel_ids"] == [3]


def test_publish_writes_inbox_and_pushes_selected_channel(tmp_path: Path):
    client = make_client(tmp_path)
    channel_id = add_channel(client)
    set_review_settings(client, channel_ids=[channel_id], in_app=True)
    sender = FakeSender()

    result = publish(client, sender)

    assert result["in_app"] is True
    assert [item["ok"] for item in result["deliveries"]] == [True]
    assert inbox_count(client) == 1
    assert len(sender.calls) == 1
    assert sender.calls[0]["type"] == "feishu"
    assert sender.calls[0]["config"]["webhook_url"] == "https://example.com/hook"
    assert "集中度很高" in sender.calls[0]["content"]


def test_publish_skips_inbox_when_in_app_is_off(tmp_path: Path):
    client = make_client(tmp_path)
    channel_id = add_channel(client)
    set_review_settings(client, channel_ids=[channel_id], in_app=False)
    sender = FakeSender()

    result = publish(client, sender)

    assert result["in_app"] is False
    assert inbox_count(client) == 0
    assert len(sender.calls) == 1


def test_publish_skips_disabled_channels(tmp_path: Path):
    client = make_client(tmp_path)
    channel_id = add_channel(client, enabled=False)
    set_review_settings(client, channel_ids=[channel_id], in_app=False)
    sender = FakeSender()

    result = publish(client, sender)

    assert sender.calls == []
    assert result["deliveries"][0]["ok"] is False
    assert result["deliveries"][0]["error"] == "channel_unavailable"


def test_publish_survives_a_channel_error(tmp_path: Path):
    client = make_client(tmp_path)
    channel_id = add_channel(client)
    set_review_settings(client, channel_ids=[channel_id], in_app=False)

    class Boom(FakeSender):
        def send(self, *args, **kwargs):
            raise RuntimeError("webhook rejected")

    result = publish(client, Boom())

    assert result["deliveries"][0]["ok"] is False
    assert "webhook rejected" in result["deliveries"][0]["error"]


def test_channel_update_keeps_masked_secret(tmp_path: Path):
    client = make_client(tmp_path)
    channel_id = add_channel(client)

    listed = client.get("/api/channels").json()["items"][0]
    assert listed["config"]["webhook_url"] == "••••••••"

    response = client.put(
        f"/api/channels/{channel_id}",
        json={
            "name": "飞书 · 生产",
            "config": {
                "webhook_url": "••••••••",
                "app_url": "http://127.0.0.1:8000",
            },
        },
    )
    assert response.status_code == 200, response.text

    with client.app.state.session_factory() as db:
        row = db.get(NotifyChannel, channel_id)
        config = json.loads(client.app.state.secret_box.decrypt(row.config_encrypted))
    assert row.name == "飞书 · 生产"
    assert config["webhook_url"] == "https://example.com/hook"
    assert config["app_url"] == "http://127.0.0.1:8000"


def seed_portfolio(client) -> int:
    cn_id, _ = seed_instruments(client)
    client.app.state.quote_service.quotes["600519"] = quote(
        "600519", current_price=1510.0, previous_close=1500.0
    )
    created = client.post(
        "/api/portfolios",
        json={"name": "我的持仓", "description": "", "instrument_ids": [cn_id]},
    )
    assert created.status_code == 201, created.text
    portfolio_id = created.json()["id"]
    trade = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 3000.0,
        },
    )
    assert trade.status_code == 201, trade.text
    return portfolio_id


def test_run_report_endpoint_generates_and_delivers(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_review_settings(client, channel_ids=[channel_id], in_app=True)
    sender = FakeSender()
    client.app.state.notification_sender = sender

    response = client.post(f"/api/portfolios/{portfolio_id}/report/run", json={})

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "success"
    assert body["content_markdown"].strip()
    assert body["delivery"]["in_app"] is True
    assert body["delivery"]["deliveries"][0]["ok"] is True
    assert len(sender.calls) == 1
    assert inbox_count(client) == 1
