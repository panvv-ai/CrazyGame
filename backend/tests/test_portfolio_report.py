from __future__ import annotations

from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

from src.crazygame.domain.models import Instrument, Portfolio
from src.crazygame.services.market import QuoteSnapshot
from src.crazygame.services.portfolio_report import (
    DATA_ONLY_NOTICE,
    PortfolioReportService,
)
from src.crazygame.services.portfolio_service import PortfolioService
from support import make_client, quote, seed_instruments

TRADE_DATE = date(2026, 11, 27)


class FakeAI:
    def __init__(self, text: str = "## 解读\n今天表现平稳，注意集中度。", error=None):
        self.text = text
        self.error = error

    def complete(self, messages):
        if self.error is not None:
            raise self.error
        return self.text


def seed_instrument(
    client: TestClient, symbol: str, *, market: str = "CN", asset_type: str = "stock"
) -> int:
    currency = "CNY" if market in {"CN", "FUND"} else "USD"
    with client.app.state.session_factory() as db:
        item = Instrument(
            symbol=symbol,
            name=symbol,
            market=market,
            asset_type=asset_type,
            currency=currency,
            quote_mode="estimated" if asset_type == "open_end_fund" else "realtime",
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item.id


def create_portfolio(
    client: TestClient, name: str, instrument_id: int, *, capital: float = 20000.0
) -> int:
    response = client.post(
        "/api/portfolios",
        json={
            "name": name,
            "description": "",
            "capital": capital,
            "instrument_ids": [instrument_id],
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def buy(client: TestClient, portfolio_id: int, instrument_id: int, amount: float) -> None:
    response = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": instrument_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": amount,
        },
    )
    assert response.status_code == 201, response.text


def set_subscribed(client: TestClient, portfolio_id: int, value: bool = True) -> None:
    with client.app.state.session_factory() as db:
        db.get(Portfolio, portfolio_id).report_subscribed = value
        db.commit()


def build_service(client: TestClient, ai=None) -> PortfolioReportService:
    portfolio_service = PortfolioService(
        session_factory=client.app.state.session_factory,
        quote_service=client.app.state.quote_service,
    )
    return PortfolioReportService(
        session_factory=client.app.state.session_factory,
        portfolio_service=portfolio_service,
        ai_client=ai,
    )


def stock_portfolio(client: TestClient, name: str = "稳健底仓") -> tuple[int, int]:
    cn_id, _ = seed_instruments(client)
    client.app.state.quote_service.quotes["600519"] = quote(
        "600519", current_price=1510.0, previous_close=1500.0
    )
    portfolio_id = create_portfolio(client, name, cn_id)
    buy(client, portfolio_id, cn_id, 3000.0)
    return portfolio_id, cn_id


def test_report_generated_without_llm_is_data_only(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id, _ = stock_portfolio(client)
    result = build_service(client, ai=None).generate_one(
        portfolio_id, TRADE_DATE, language="zh-CN"
    )
    assert result["status"] == "success"
    assert result["content_markdown"].strip()
    assert "模型" not in result["content_markdown"]


def test_report_marks_estimated_fund_freshness(tmp_path: Path):
    client = make_client(tmp_path)
    fund_id = seed_instrument(
        client, "005827", market="FUND", asset_type="open_end_fund"
    )
    client.app.state.quote_service.points["005827"] = [(date(2026, 11, 24), 2.0)]
    client.app.state.quote_service.quotes["005827"] = QuoteSnapshot(
        symbol="005827",
        name="易方达蓝筹精选",
        market="FUND",
        current_price=2.1,
        change_pct=0.5,
        previous_close=2.09,
        as_of="2026-11-27T15:00:00+08:00",
        source="eastmoney_fund",
        freshness="estimated",
    )
    portfolio_id = create_portfolio(client, "债券基金定投", fund_id)
    buy(client, portfolio_id, fund_id, 2000.0)

    result = build_service(client, ai=None).generate_one(
        portfolio_id, TRADE_DATE, language="zh-CN"
    )
    assert result["payload"]["fund_freshness"] == "estimated"


def test_report_is_idempotent_per_trade_date(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id, _ = stock_portfolio(client)
    service = build_service(client, ai=None)
    first = service.generate_one(portfolio_id, TRADE_DATE, language="zh-CN")
    second = service.generate_one(portfolio_id, TRADE_DATE, language="zh-CN")
    assert first["id"] == second["id"]
    assert second.get("cached") is True


def test_llm_failure_keeps_data_report(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id, _ = stock_portfolio(client)
    result = build_service(client, ai=FakeAI(error=RuntimeError("boom"))).generate_one(
        portfolio_id, TRADE_DATE, language="zh-CN"
    )
    assert result["status"] == "success"
    assert result["content_markdown"].strip()
    assert "boom" in result["error"]


def test_llm_report_keeps_the_estimate_notice(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id, _ = stock_portfolio(client)
    service = build_service(client, ai=FakeAI(text="## 解读\n结构稳定，注意集中度。"))

    result = service.generate_one(portfolio_id, TRADE_DATE, language="zh-CN")

    assert result["content_markdown"].startswith("## 解读")
    assert DATA_ONLY_NOTICE["zh-CN"] in result["content_markdown"]


def test_only_subscribed_portfolios_are_generated(tmp_path: Path):
    client = make_client(tmp_path)
    subscribed, cn_id = stock_portfolio(client, name="已订阅")
    silent = create_portfolio(client, "未订阅", cn_id)
    set_subscribed(client, subscribed, True)

    results = build_service(client, ai=None).generate_all(
        TRADE_DATE, language="zh-CN"
    )
    assert [item["portfolio_id"] for item in results] == [subscribed]
    assert silent not in [item["portfolio_id"] for item in results]


def test_report_endpoints_return_latest_and_by_date(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id, _ = stock_portfolio(client)
    build_service(client, ai=None).generate_one(portfolio_id, TRADE_DATE, language="zh-CN")

    latest = client.get(f"/api/portfolios/{portfolio_id}/report/latest")
    assert latest.status_code == 200
    assert latest.json()["trade_date"] == "2026-11-27"

    by_date = client.get(f"/api/portfolios/{portfolio_id}/report/2026-11-27")
    assert by_date.status_code == 200
    assert by_date.json()["payload"]["market_value"] == 3020.0

    assert (
        client.get(f"/api/portfolios/{portfolio_id}/report/1999-01-01").status_code
        == 404
    )
