from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from src.crazygame.domain.models import InboxMessage, NotifyChannel, Portfolio
from src.crazygame.services.scheduler import generate_portfolio_reports
from support import make_client, quote, seed_instruments

SHANGHAI = ZoneInfo("Asia/Shanghai")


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


def set_subscription(
    client, portfolio_id: int, *, channel_ids: list[int], frequency_days: int = 1
) -> None:
    response = client.put(
        f"/api/portfolios/{portfolio_id}", json={"report_subscribed": True}
    )
    assert response.status_code == 200, response.text
    response = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={
            "push_enabled": bool(channel_ids),
            "channel_ids": channel_ids,
            "frequency_days": frequency_days,
        },
    )
    assert response.status_code == 200, response.text


def generate(client, at: datetime) -> None:
    generate_portfolio_reports(client.app, now=at)


def inbox_count(client) -> int:
    with client.app.state.session_factory() as db:
        return int(db.scalar(select(func.count()).select_from(InboxMessage)) or 0)


def last_pushed_on(client, portfolio_id: int) -> str | None:
    with client.app.state.session_factory() as db:
        return db.get(Portfolio, portfolio_id).report_last_pushed_on


def test_report_writes_inbox_and_pushes_selected_channel(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_subscription(client, portfolio_id, channel_ids=[channel_id])
    sender = FakeSender()
    client.app.state.notification_sender = sender

    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))

    assert inbox_count(client) == 1
    assert len(sender.calls) == 1
    assert sender.calls[0]["type"] == "feishu"
    assert sender.calls[0]["config"]["webhook_url"] == "https://example.com/hook"
    assert last_pushed_on(client, portfolio_id) == "2026-11-27"


def test_report_is_in_app_only_when_push_is_disabled(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    set_subscription(client, portfolio_id, channel_ids=[])
    sender = FakeSender()
    client.app.state.notification_sender = sender

    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))

    assert inbox_count(client) == 1
    assert sender.calls == []
    assert last_pushed_on(client, portfolio_id) is None


def test_report_frequency_skips_external_push_until_due(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_subscription(
        client, portfolio_id, channel_ids=[channel_id], frequency_days=7
    )
    sender = FakeSender()
    client.app.state.notification_sender = sender

    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))
    generate(client, datetime(2026, 11, 30, 16, 30, tzinfo=SHANGHAI))

    assert inbox_count(client) == 2
    assert len(sender.calls) == 1
    assert last_pushed_on(client, portfolio_id) == "2026-11-27"


def test_report_frequency_pushes_again_when_due(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_subscription(
        client, portfolio_id, channel_ids=[channel_id], frequency_days=7
    )
    sender = FakeSender()
    client.app.state.notification_sender = sender

    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))
    generate(client, datetime(2026, 12, 4, 16, 30, tzinfo=SHANGHAI))

    assert inbox_count(client) == 2
    assert len(sender.calls) == 2
    assert last_pushed_on(client, portfolio_id) == "2026-12-04"


def test_same_day_retry_does_not_duplicate_inbox_or_push(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_subscription(client, portfolio_id, channel_ids=[channel_id])
    sender = FakeSender()
    client.app.state.notification_sender = sender

    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))
    generate(client, datetime(2026, 11, 27, 16, 38, tzinfo=SHANGHAI))

    assert inbox_count(client) == 1
    assert len(sender.calls) == 1


def test_manual_report_does_not_notify_but_scheduler_still_does(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_subscription(client, portfolio_id, channel_ids=[channel_id])
    sender = FakeSender()
    client.app.state.notification_sender = sender

    response = client.post(f"/api/portfolios/{portfolio_id}/report/run", json={})
    assert response.status_code == 200, response.text
    assert inbox_count(client) == 0
    assert sender.calls == []

    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))

    assert inbox_count(client) == 1
    assert len(sender.calls) == 1


def test_manual_refresh_with_notify_overwrites_inbox_and_repushes_subscribed_channels(
    tmp_path: Path,
):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_subscription(client, portfolio_id, channel_ids=[channel_id])
    sender = FakeSender()
    client.app.state.notification_sender = sender

    # Initial scheduled report & push on 2026-11-27
    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))
    assert inbox_count(client) == 1
    assert len(sender.calls) == 1

    # Manual refresh with notify=True on the same day updates inbox in place and re-pushes
    response = client.post(
        f"/api/portfolios/{portfolio_id}/report/run",
        json={"trade_date": "2026-11-27", "notify": True},
    )
    assert response.status_code == 200, response.text
    assert inbox_count(client) == 1
    assert len(sender.calls) == 2

    # When unsubscribed, manual refresh still succeeds without pushing external channels
    client.put(f"/api/portfolios/{portfolio_id}", json={"report_subscribed": False})
    unsub = client.post(
        f"/api/portfolios/{portfolio_id}/report/run",
        json={"trade_date": "2026-11-27", "notify": True},
    )
    assert unsub.status_code == 200, unsub.text
    assert len(sender.calls) == 2


def test_push_failure_keeps_inbox_and_does_not_mark_pushed(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_subscription(client, portfolio_id, channel_ids=[channel_id])
    client.app.state.notification_sender = FakeSender(ok=False)

    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))

    assert inbox_count(client) == 1
    assert last_pushed_on(client, portfolio_id) is None


def test_disabled_channel_after_configuration_is_skipped(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    channel_id = add_channel(client)
    set_subscription(client, portfolio_id, channel_ids=[channel_id])
    client.put(f"/api/channels/{channel_id}", json={"enabled": False})
    sender = FakeSender()
    client.app.state.notification_sender = sender

    generate(client, datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI))

    assert inbox_count(client) == 1
    assert sender.calls == []
    assert last_pushed_on(client, portfolio_id) is None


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


def test_concurrent_report_run_returns_409_report_in_progress(tmp_path: Path):
    import threading

    client = make_client(tmp_path)
    portfolio_id = seed_portfolio(client)
    started = threading.Event()
    release = threading.Event()

    class SlowAI:
        model = "slow-model"

        def complete(self, messages):
            started.set()
            release.wait(timeout=5)
            return "## 慢速日报"

    client.app.state.ai = SlowAI()
    first_result: dict = {}

    def run_first():
        resp = client.post(
            f"/api/portfolios/{portfolio_id}/report/run",
            json={"trade_date": "2026-11-27", "notify": False},
        )
        first_result["status"] = resp.status_code

    worker = threading.Thread(target=run_first)
    worker.start()
    assert started.wait(timeout=5)

    second = client.post(
        f"/api/portfolios/{portfolio_id}/report/run",
        json={"trade_date": "2026-11-27", "notify": True},
    )
    assert second.status_code == 409
    assert second.json()["detail"]["code"] == "report_in_progress"

    release.set()
    worker.join(timeout=5)
    assert first_result["status"] == 200

    # After completion, a subsequent run succeeds normally
    third = client.post(
        f"/api/portfolios/{portfolio_id}/report/run",
        json={"trade_date": "2026-11-27", "notify": False},
    )
    assert third.status_code == 200
