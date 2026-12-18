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


def test_overview_pulse_prioritizes_watchlist_and_backfills_top5(
    tmp_path: Path, monkeypatch
):
    from datetime import datetime, timezone
    from src.crazygame.services.ai_news import IntelItem, NewsService

    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    client.post(
        "/api/watchlist",
        json={
            "symbol": "600519",
            "name": "贵州茅台",
            "market": "CN",
            "asset_type": "stock",
            "currency": "CNY",
            "quote_mode": "realtime",
            "kind": "stock",
        },
    )
    now = datetime.now(timezone.utc)
    fake_items = [
        IntelItem(
            title="央行宣布降准0.25个百分点，释放流动性",
            summary="提振市场情绪",
            url="https://em.test/1",
            source="财联社",
            published_at=now,
        ),
        IntelItem(
            title="贵州茅台回购进展披露，白酒板块大涨",
            summary="业绩稳健超预期",
            url="https://em.test/2",
            source="东财7x24快讯",
            published_at=now,
        ),
        IntelItem(
            title="美联储释放鹰派信号，纳指下挫",
            summary="美债收益率走高",
            url="https://em.test/3",
            source="东财7x24快讯",
            published_at=now,
        ),
        IntelItem(
            title="国际黄金突破新高，原油走强",
            summary="地缘局势升温",
            url="https://em.test/4",
            source="东财7x24快讯",
            published_at=now,
        ),
        IntelItem(
            title="算力芯片板块午后异动拉升",
            summary="AI资本开支加速",
            url="https://em.test/5",
            source="东财7x24快讯",
            published_at=now,
        ),
        IntelItem(
            title="新能源锂电上游价格企稳",
            summary="行业排产回暖",
            url="https://em.test/6",
            source="东财7x24快讯",
            published_at=now,
        ),
    ]
    monkeypatch.setattr(
        NewsService, "fetch_fast_news", lambda self, limit=40: fake_items
    )

    resp = client.get("/api/overview/pulse?limit=5")
    assert resp.status_code == 200
    body = resp.json()
    assert body["freshness"] == "live"
    assert body["source"]
    assert body["as_of"]
    assert len(body["items"]) == 5
    assert body["items"][0]["matched_instrument_id"] == cn_id
    assert body["items"][0]["sentiment"] == "bullish"
    assert body["items"][1]["matched_names"] == []


def test_overview_pulse_uses_configured_external_provider_and_respects_disabled(
    tmp_path: Path, monkeypatch
):
    from datetime import datetime, timezone
    from src.crazygame.services.ai_news import IntelItem, NewsService

    client = make_client(tmp_path)
    now = datetime.now(timezone.utc)
    monkeypatch.setattr(
        NewsService,
        "_provider_config",
        lambda self: {"enabled": True, "provider": "bocha", "api_key": "secret"},
    )
    monkeypatch.setattr(NewsService, "fetch_fast_news", lambda self, limit=40: [])
    monkeypatch.setattr(
        NewsService,
        "_fetch_external",
        lambda self, keyword, provider, api_key: [
            IntelItem(
                title="博查检索：算力板块突发大涨",
                summary="市场情绪走强",
                url="https://bocha.test/1",
                source="博查财经",
                published_at=now,
            )
        ],
    )
    resp = client.get("/api/overview/pulse?limit=5")
    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "bocha"
    assert len(body["items"]) == 1
    assert body["items"][0]["source"] == "博查财经"

    monkeypatch.setattr(
        NewsService,
        "_provider_config",
        lambda self: {"enabled": False, "provider": "bocha", "api_key": "secret"},
    )
    disabled = client.get("/api/overview/pulse?limit=5").json()
    assert disabled["disabled"] is True
    assert disabled["items"] == []

