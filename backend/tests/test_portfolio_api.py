from __future__ import annotations

from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

from support import make_client, quote, seed_instruments


def create_portfolio(
    client: TestClient, instrument_ids: list[int], capital: float = 20000.0
) -> int:
    response = client.post(
        "/api/portfolios",
        json={
            "name": "稳健底仓",
            "description": "",
            "capital": capital,
            "instrument_ids": instrument_ids,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_create_portfolio_rejects_mixed_scope(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, us_id = seed_instruments(client)
    response = client.post(
        "/api/portfolios",
        json={"name": "混合", "instrument_ids": [cn_id, us_id]},
    )
    assert response.status_code == 422


def test_buy_by_amount_converts_to_quantity(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 3000.0,
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["price"] == 1500.0
    assert round(body["quantity"], 6) == 2.0
    assert body["priced_at"] == "2026-11-24"


def test_sell_more_than_held_returns_422(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 1500.0,
        },
    )
    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "sell",
            "trade_date": "2026-11-24",
            "input_mode": "shares",
            "quantity": 5.0,
        },
    )
    assert response.status_code == 422


def test_trade_date_priced_from_close(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-20",
            "input_mode": "shares",
            "quantity": 1.0,
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["price"] == 1400.0
    assert response.json()["priced_at"] == "2026-11-20"


def test_trade_date_before_history_falls_back_to_earliest_close(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-01-05",
            "input_mode": "shares",
            "quantity": 1.0,
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["price"] == 1400.0
    assert body["priced_at"] == "2026-11-20"


def test_backdated_sell_is_rejected(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "shares",
            "quantity": 2.0,
        },
    )
    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "sell",
            "trade_date": "2026-11-01",
            "input_mode": "shares",
            "quantity": 2.0,
        },
    )
    assert response.status_code == 422
    assert client.get(f"/api/portfolios/{portfolio_id}").status_code == 200


def test_deleting_a_buy_that_breaks_the_ledger_is_rejected(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    buy = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-20",
            "input_mode": "shares",
            "quantity": 2.0,
        },
    ).json()
    client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "sell",
            "trade_date": "2026-11-24",
            "input_mode": "shares",
            "quantity": 1.0,
        },
    )

    response = client.delete(f"/api/portfolios/{portfolio_id}/trades/{buy['id']}")

    assert response.status_code == 422
    assert client.get(f"/api/portfolios/{portfolio_id}").status_code == 200


def test_creates_an_empty_portfolio_that_can_receive_a_trade(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    response = client.post(
        "/api/portfolios",
        json={"name": "空组合", "capital": 5000.0, "scope": "cn"},
    )
    assert response.status_code == 201, response.text
    portfolio_id = response.json()["id"]
    trade = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 1000.0,
        },
    )
    assert trade.status_code == 201, trade.text


def test_series_starts_at_the_first_trade(tmp_path: Path):
    from datetime import date

    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    client.app.state.quote_service.points["600519"] = [
        (date(2026, 11, 18), 1400.0),
        (date(2026, 11, 20), 1400.0),
        (date(2026, 11, 24), 1500.0),
    ]
    portfolio_id = create_portfolio(client, [cn_id])
    client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-20",
            "input_mode": "amount",
            "amount": 3000.0,
        },
    )
    body = client.get(f"/api/portfolios/{portfolio_id}/series?days=365").json()
    assert body["points"][0]["date"] == "2026-11-20"


def test_summary_reuses_daily_points_within_one_request(tmp_path: Path):
    from src.crazygame.domain.models import Portfolio
    from src.crazygame.services.portfolio_service import PortfolioService

    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = create_portfolio(client, [cn_id])
    client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 3000.0,
        },
    )

    quote_service = client.app.state.quote_service
    calls = {"count": 0}
    original = quote_service.fetch_daily_points

    def counting(instrument, *, days=365):
        calls["count"] += 1
        return original(instrument, days=days)

    quote_service.fetch_daily_points = counting
    service = PortfolioService(client.app.state.session_factory, quote_service)
    with client.app.state.session_factory() as db:
        portfolio = db.get(Portfolio, portfolio_id)
        service.summary(db, portfolio)
        service.summary(db, portfolio)

    assert calls["count"] == 1


def test_detail_reports_market_value_and_cash(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    client.app.state.quote_service.quotes["600519"] = quote(
        "600519", current_price=1510.0, previous_close=1500.0, change_pct=0.67
    )
    portfolio_id = create_portfolio(client, [cn_id], capital=20000.0)
    client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 3000.0,
        },
    )
    body = client.get(f"/api/portfolios/{portfolio_id}").json()
    assert body["market_value"] == 3020.0
    assert body["cash"] == 17000.0
    assert body["cash_overdrawn"] is False
    assert body["total_pnl"] == 20.0
    assert round(body["day_change"], 2) == 20.0
    assert body["positions"][0]["quantity"] == 2.0


def test_portfolios_list_newest_first_and_reorder(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    first = client.post(
        "/api/portfolios",
        json={"name": "第一个", "instrument_ids": [cn_id]},
    ).json()["id"]
    second = client.post(
        "/api/portfolios",
        json={"name": "第二个", "instrument_ids": [cn_id]},
    ).json()["id"]

    names = [item["name"] for item in client.get("/api/portfolios").json()["items"]]
    assert names == ["第二个", "第一个"]

    response = client.put(
        "/api/portfolios/order", json={"item_ids": [first, second]}
    )
    assert response.status_code == 200, response.text
    names = [item["name"] for item in response.json()["items"]]
    assert names == ["第一个", "第二个"]


def test_empty_portfolio_adopts_the_first_trade_market(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, us_id = seed_instruments(client)
    client.app.state.quote_service.points["AAPL"] = [(date(2026, 11, 24), 200.0)]
    portfolio_id = client.post(
        "/api/portfolios", json={"name": "待定"}
    ).json()["id"]

    assert client.get(f"/api/portfolios/{portfolio_id}").json()["scope"] == ""

    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": us_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 1000.0,
        },
    )
    assert response.status_code == 201, response.text
    detail = client.get(f"/api/portfolios/{portfolio_id}").json()
    assert detail["scope"] == "us"
    assert detail["currency"] == "USD"

    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 1000.0,
        },
    )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "scope_mismatch"


def test_trade_accepts_a_new_instrument_payload(tmp_path: Path):
    client = make_client(tmp_path)
    client.app.state.quote_service.points["NVDA"] = [(date(2026, 11, 24), 100.0)]
    portfolio_id = client.post(
        "/api/portfolios", json={"name": "新标的"}
    ).json()["id"]

    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument": {
                "symbol": "NVDA",
                "name": "英伟达",
                "market": "US",
                "asset_type": "stock",
            },
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 500.0,
        },
    )
    assert response.status_code == 201, response.text

    detail = client.get(f"/api/portfolios/{portfolio_id}").json()
    assert detail["scope"] == "us"
    assert [position["symbol"] for position in detail["positions"]] == ["NVDA"]
