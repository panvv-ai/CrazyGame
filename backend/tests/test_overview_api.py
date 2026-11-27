from __future__ import annotations

from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

from src.crazygame.domain.models import Instrument, Portfolio, PortfolioReport
from support import make_client, quote, seed_instruments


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
            quote_mode="realtime",
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item.id


def create_portfolio(
    client: TestClient,
    name: str,
    instrument_ids: list[int],
    capital: float,
) -> int:
    response = client.post(
        "/api/portfolios",
        json={
            "name": name,
            "description": "",
            "capital": capital,
            "instrument_ids": instrument_ids,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def buy(client: TestClient, portfolio_id: int, instrument_id: int, amount: float):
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


def two_portfolios(client: TestClient) -> tuple[int, int]:
    cn_id, us_id = seed_instruments(client)
    client.app.state.quote_service.points["AAPL"] = [(date(2026, 11, 24), 200.0)]
    client.app.state.quote_service.quotes["600519"] = quote(
        "600519", current_price=1510.0, previous_close=1500.0
    )
    client.app.state.quote_service.quotes["AAPL"] = quote(
        "AAPL", market="US", current_price=210.0, previous_close=200.0
    )
    cn_portfolio = create_portfolio(client, "A股组合", [cn_id], 20000.0)
    buy(client, cn_portfolio, cn_id, 3000.0)
    us_portfolio = create_portfolio(client, "美股组合", [us_id], 10000.0)
    buy(client, us_portfolio, us_id, 2000.0)
    return cn_portfolio, us_portfolio


def test_aggregate_sums_all_portfolios(tmp_path: Path):
    client = make_client(tmp_path)
    two_portfolios(client)
    body = client.get("/api/overview/aggregate").json()
    assert body["market_value"] == 5120.0
    assert body["day_pnl"] == 120.0
    assert body["total_pnl"] == 120.0
    assert body["invested"] == 5000.0
    assert body["cash"] == 25000.0


def test_ranking_sorts_desc_by_return_and_day(tmp_path: Path):
    client = make_client(tmp_path)
    slow_id = seed_instrument(client, "AAA")
    fast_id = seed_instrument(client, "BBB")
    client.app.state.quote_service.points["AAA"] = [(date(2026, 11, 24), 1000.0)]
    client.app.state.quote_service.points["BBB"] = [(date(2026, 11, 24), 100.0)]
    client.app.state.quote_service.quotes["AAA"] = quote(
        "AAA", current_price=1200.0, previous_close=1190.0
    )
    client.app.state.quote_service.quotes["BBB"] = quote(
        "BBB", current_price=110.0, previous_close=100.0
    )
    slow = create_portfolio(client, "慢涨", [slow_id], 5000.0)
    buy(client, slow, slow_id, 1000.0)
    fast = create_portfolio(client, "快涨", [fast_id], 5000.0)
    buy(client, fast, fast_id, 1000.0)

    by_return = client.get("/api/overview/ranking?sort=return").json()["items"]
    assert [item["name"] for item in by_return] == ["慢涨", "快涨"]

    by_day = client.get("/api/overview/ranking?sort=day").json()["items"]
    assert [item["name"] for item in by_day] == ["快涨", "慢涨"]


def test_ranking_failure_does_not_break_aggregate(tmp_path: Path, monkeypatch):
    from src.crazygame.services.portfolio_service import PortfolioService

    client = make_client(tmp_path)
    two_portfolios(client)

    original = PortfolioService.summary

    def maybe_boom(self, db, portfolio, *, include_streak=True):
        if include_streak:
            raise RuntimeError("ranking exploded")
        return original(self, db, portfolio, include_streak=include_streak)

    monkeypatch.setattr(PortfolioService, "summary", maybe_boom)

    assert client.get("/api/overview/aggregate").status_code == 200
    assert client.get("/api/overview/ranking").status_code == 500


def test_movers_limited_and_sorted_by_abs_change(tmp_path: Path):
    client = make_client(tmp_path)
    for symbol, change in (("AAA", 5.0), ("BBB", -8.0), ("CCC", 1.0)):
        client.post(
            "/api/watchlist",
            json={
                "symbol": symbol,
                "name": symbol,
                "market": "CN",
                "asset_type": "stock",
                "currency": "CNY",
                "quote_mode": "realtime",
                "kind": "stock",
            },
        )
        client.app.state.quote_service.quotes[symbol] = quote(
            symbol, current_price=10.0, previous_close=10.0, change_pct=change
        )
    body = client.get("/api/watchlist/movers?limit=2").json()
    assert [item["symbol"] for item in body["items"]] == ["BBB", "AAA"]


def test_insight_returns_latest_subscribed_report(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    subscribed = create_portfolio(client, "订阅组合", [cn_id], 20000.0)
    silent = create_portfolio(client, "未订阅组合", [cn_id], 20000.0)
    with client.app.state.session_factory() as db:
        db.get(Portfolio, subscribed).report_subscribed = True
        db.add_all(
            [
                PortfolioReport(
                    portfolio_id=subscribed,
                    trade_date="2026-11-26",
                    status="success",
                    content_markdown="旧报告",
                ),
                PortfolioReport(
                    portfolio_id=subscribed,
                    trade_date="2026-11-27",
                    status="success",
                    content_markdown="最新报告",
                ),
                PortfolioReport(
                    portfolio_id=silent,
                    trade_date="2026-11-28",
                    status="success",
                    content_markdown="未订阅不应出现",
                ),
            ]
        )
        db.commit()
    body = client.get("/api/overview/insight").json()
    assert body["portfolio_id"] == subscribed
    assert body["content_markdown"] == "最新报告"


def test_insight_204_when_no_report(tmp_path: Path):
    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    create_portfolio(client, "空组合", [cn_id], 20000.0)
    assert client.get("/api/overview/insight").status_code == 204
