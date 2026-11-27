from __future__ import annotations

from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

from src.crazygame.api.app import create_app
from src.crazygame.core.config import AppConfig
from src.crazygame.domain.models import Instrument
from src.crazygame.services.market import QuoteSnapshot

ENCRYPTION_KEY = "portfolio-test-secret-key-long-enough"

DEFAULT_POINTS = {
    "600519": [
        (date(2026, 11, 20), 1400.0),
        (date(2026, 11, 24), 1500.0),
    ]
}


class FakeQuoteService:
    """只提供测试需要的两种能力：日线取价与实时行情。"""

    def __init__(self, points: dict[str, list[tuple[date, float]]] | None = None):
        self.points = points or {}
        self.quotes: dict[str, QuoteSnapshot] = {}
        self.fail_points = False

    def fetch_daily_points(self, instrument, *, days: int = 365):
        if self.fail_points:
            raise RuntimeError("quote source unavailable")
        return list(self.points.get(instrument.symbol, []))

    def fetch_quotes(self, instruments):
        return {
            (item.symbol, item.market): self.quotes[item.symbol]
            for item in instruments
            if item.symbol in self.quotes
        }


def make_client(tmp_path: Path, name: str = "test.db") -> TestClient:
    app = create_app(
        AppConfig(
            data_dir=tmp_path,
            database_url=f"sqlite+pysqlite:///{tmp_path / name}",
            encryption_key=ENCRYPTION_KEY,
            enable_scheduler=False,
        )
    )
    client = TestClient(app)
    client.__enter__()
    client.app.state.quote_service = FakeQuoteService(DEFAULT_POINTS)
    return client


def seed_instruments(client: TestClient) -> tuple[int, int]:
    """写入一只 A 股与一只美股，返回各自 id。"""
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


def quote(
    symbol: str,
    *,
    market: str = "CN",
    current_price: float,
    previous_close: float,
    change_pct: float | None = None,
) -> QuoteSnapshot:
    return QuoteSnapshot(
        symbol=symbol,
        name=symbol,
        market=market,
        current_price=current_price,
        change_pct=change_pct,
        previous_close=previous_close,
        as_of="2026-11-27T15:00:00+08:00",
        source="marketdata",
        freshness="live",
    )
