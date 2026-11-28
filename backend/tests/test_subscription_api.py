from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from support import make_client, seed_instruments


def create_portfolio(client: TestClient, instrument_ids: list[int]) -> int:
    response = client.post(
        "/api/portfolios",
        json={
            "name": "订阅组合",
            "description": "",
            "capital": 20000.0,
            "instrument_ids": instrument_ids,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def create_channel(client: TestClient, *, enabled: bool = True) -> int:
    response = client.post(
        "/api/channels",
        json={
            "name": "飞书",
            "type": "feishu",
            "config": {"webhook": "https://example.com/hook"},
            "enabled": enabled,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def subscribe(client: TestClient, portfolio_id: int) -> dict:
    response = client.put(
        f"/api/portfolios/{portfolio_id}", json={"report_subscribed": True}
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_portfolio_subscription_defaults(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])

    body = client.get(f"/api/portfolios/{portfolio_id}").json()
    assert body["report_subscribed"] is False
    assert body["subscription"] == {
        "in_app": True,
        "push_enabled": False,
        "channel_ids": [],
        "frequency_days": 1,
        "last_pushed_on": None,
        "report_time": "16:30",
    }


def test_subscription_requires_an_active_subscription(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])

    response = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={"push_enabled": False, "channel_ids": [], "frequency_days": 1},
    )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "not_subscribed"


def test_subscription_persists_push_channel_and_frequency(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    subscribe(client, portfolio_id)
    channel_id = create_channel(client)

    response = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={
            "push_enabled": True,
            "channel_ids": [channel_id],
            "frequency_days": 7,
        },
    )
    assert response.status_code == 200, response.text
    subscription = response.json()["subscription"]
    assert subscription["in_app"] is True
    assert subscription["push_enabled"] is True
    assert subscription["channel_ids"] == [channel_id]
    assert subscription["frequency_days"] == 7
    assert subscription["report_time"] == "16:30"


def test_subscription_rejects_unsupported_frequency(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    subscribe(client, portfolio_id)

    response = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={"push_enabled": False, "channel_ids": [], "frequency_days": 3},
    )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "unsupported_frequency"


def test_push_requires_at_least_one_channel(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    subscribe(client, portfolio_id)

    response = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={"push_enabled": True, "channel_ids": [], "frequency_days": 1},
    )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "push_channel_required"


def test_push_rejects_missing_or_disabled_channels(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    subscribe(client, portfolio_id)
    disabled_id = create_channel(client, enabled=False)

    missing = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={"push_enabled": True, "channel_ids": [99999], "frequency_days": 1},
    )
    assert missing.status_code == 422
    assert missing.json()["detail"]["code"] == "channel_unavailable"

    disabled = client.put(
        f"/api/portfolios/{portfolio_id}/subscription",
        json={
            "push_enabled": True,
            "channel_ids": [disabled_id],
            "frequency_days": 1,
        },
    )
    assert disabled.status_code == 422
    assert disabled.json()["detail"]["code"] == "channel_unavailable"
