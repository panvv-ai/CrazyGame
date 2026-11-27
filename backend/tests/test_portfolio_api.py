from __future__ import annotations

from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

from src.crazygame.api.app import create_app
from src.crazygame.core.config import AppConfig
from src.crazygame.domain.models import Instrument
from src.crazygame.services.market import QuoteSnapshot

ENCRYPTION_KEY = "portfolio-api-test-secret-key-long-enough"


class FakeQuoteService:
    """只提供测试需要的两种能力：日线取价与（空的）实时行情。"""

    def __init__(self, points: dict[str, list[tuple[date, float]]] | None = None):
        self.points = points or {}
        self.quotes: dict[str, QuoteSnapshot] = {}

    def fetch_daily_points(self, instrument, *, days: int = 365):
        return list(self.points.get(instrument.symbol, []))

    def fetch_quotes(self, instruments):
        return {
            (item.symbol, item.market): self.quotes[item.symbol]
            for item in instruments
            if item.symbol in self.quotes
        }


def make_client(tmp_path: Path) -> TestClient:
    app = create_app(
        AppConfig(
            data_dir=tmp_path,
            database_url=f"sqlite+pysqlite:///{tmp_path / 'portfolio.db'}",
            encryption_key=ENCRYPTION_KEY,
            enable_scheduler=False,
        )
    )
    client = TestClient(app)
    client.__enter__()
    client.app.state.quote_service = FakeQuoteService(
        {
            "600519": [
                (date(2026, 11, 20), 1400.0),
                (date(2026, 11, 24), 1500.0),
            ]
        }
    )
    return client


def seed_instruments(client: TestClient) -> tuple[int, int]:
    with client.app.state.session_factory() as db:
        cn = Instrument(
            symbol="600519",
            name="贵州茅台",
            market="CN",
            asset_type="stock",
            currency="CNY",
            quote_mode="realtime",
        )
        us = Instrument(
            symbol="AAPL",
            name="苹果",
            market="US",
            asset_type="stock",
            currency="USD",
            quote_mode="realtime",
        )
        db.add_all([cn, us])
        db.commit()
        db.refresh(cn)
        db.refresh(us)
        return cn.id, us.id


def create_portfolio(client: TestClient, instrument_ids: list[int], capital: float = 20000.0) -> int:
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


def test_detail_reports_market_value_and_cash(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    client.app.state.quote_service.quotes["600519"] = QuoteSnapshot(
        symbol="600519",
        name="贵州茅台",
        market="CN",
        current_price=1510.0,
        change_pct=0.67,
        previous_close=1500.0,
        as_of="2026-11-27T15:00:00+08:00",
        source="marketdata",
        freshness="live",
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
