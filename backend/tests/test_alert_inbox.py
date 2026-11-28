from __future__ import annotations

from pathlib import Path

from sqlalchemy import select

from src.crazygame.domain.models import InboxMessage, NotificationDelivery
from support import make_client, quote, seed_instruments


class FakeSender:
    def __init__(self):
        self.calls: list[dict] = []

    def send(self, channel_type, config, title, content, context=None):
        self.calls.append(
            {
                "type": channel_type,
                "config": config,
                "title": title,
                "content": content,
            }
        )
        return True


def add_channel(client) -> int:
    response = client.post(
        "/api/channels",
        json={
            "name": "飞书",
            "type": "feishu",
            "config": {"webhook_url": "https://example.com/hook"},
            "enabled": True,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def create_alert(
    client, instrument_id: int, *, channel_ids: list[int], run_now: bool = False
) -> dict:
    client.app.state.quote_service.quotes["600519"] = quote(
        "600519",
        current_price=1510.0,
        previous_close=1500.0,
        change_pct=0.67,
    )
    response = client.post(
        "/api/alerts",
        json={
            "instrument_id": instrument_id,
            "name": "",
            "metric": "price",
            "direction": "above",
            "threshold": 1500,
            "channel_ids": channel_ids,
            "once_per_day": True,
            "market_hours_only": False,
            "cooldown_minutes": 30,
            "run_now": run_now,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def inbox_rows(client) -> list[InboxMessage]:
    with client.app.state.session_factory() as db:
        return list(db.scalars(select(InboxMessage)).all())


def test_alert_hit_always_writes_an_in_app_message(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)

    create_alert(client, cn_id, channel_ids=[], run_now=True)

    rows = inbox_rows(client)
    assert len(rows) == 1
    assert rows[0].kind == "alert"
    assert rows[0].ref_kind == "alert"
    assert rows[0].ref_id is not None
    assert "- 现价：1510.00" in rows[0].body
    assert "- 涨跌幅：+0.67%" in rows[0].body
    with client.app.state.session_factory() as db:
        assert db.scalars(select(NotificationDelivery)).all() == []


def test_alert_hit_with_channel_writes_inbox_and_delivery(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    channel_id = add_channel(client)
    sender = FakeSender()
    client.app.state.notification_sender = sender

    create_alert(client, cn_id, channel_ids=[channel_id], run_now=True)

    assert len(inbox_rows(client)) == 1
    assert len(sender.calls) == 1
    with client.app.state.session_factory() as db:
        deliveries = list(db.scalars(select(NotificationDelivery)).all())
    assert len(deliveries) == 1
    assert deliveries[0].status == "delivered"


def test_alert_rejects_a_disabled_channel(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    response = client.post(
        "/api/channels",
        json={
            "name": "飞书",
            "type": "feishu",
            "config": {"webhook_url": "https://example.com/hook"},
            "enabled": False,
        },
    )
    channel_id = response.json()["id"]

    created = client.post(
        "/api/alerts",
        json={
            "instrument_id": cn_id,
            "metric": "price",
            "direction": "above",
            "threshold": 1500,
            "channel_ids": [channel_id],
        },
    )
    assert created.status_code == 422
    assert created.json()["detail"]["code"] == "channel_unavailable"


def test_channel_delete_is_blocked_while_an_alert_references_it(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    channel_id = add_channel(client)
    alert = create_alert(client, cn_id, channel_ids=[channel_id])

    blocked = client.delete(f"/api/channels/{channel_id}")
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "channel_in_use"
    assert blocked.json()["detail"]["count"] == 1

    client.patch(f"/api/alerts/{alert['id']}", json={"channel_ids": []})
    deleted = client.delete(f"/api/channels/{channel_id}")
    assert deleted.status_code == 200, deleted.text
    assert client.get("/api/channels").json()["items"] == []


def test_channel_delete_is_blocked_while_a_subscription_references_it(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    channel_id = add_channel(client)
    portfolio_id = client.post(
        "/api/portfolios", json={"name": "订阅", "instrument_ids": [cn_id]}
    ).json()["id"]
    client.put(f"/api/portfolios/{portfolio_id}", json={"report_subscribed": True})
    response = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={
            "push_enabled": True,
            "channel_ids": [channel_id],
            "frequency_days": 1,
        },
    )
    assert response.status_code == 200, response.text

    blocked = client.delete(f"/api/channels/{channel_id}")
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["references"] == [
        {"kind": "portfolio", "id": portfolio_id}
    ]

    response = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={"push_enabled": False, "channel_ids": [], "frequency_days": 1},
    )
    assert response.status_code == 200, response.text
    assert client.delete(f"/api/channels/{channel_id}").status_code == 200
