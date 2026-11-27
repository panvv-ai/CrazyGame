from __future__ import annotations

from pathlib import Path

from src.crazygame.services.ai_chat import AIChatService
from support import make_client, quote, seed_instruments


def stock_portfolio(client) -> tuple[int, int]:
    cn_id, _ = seed_instruments(client)
    # make_client 替换了 app.state.quote_service，AI 上下文服务持有一份旧引用，需同步
    client.app.state.ai_context_service.quote_service = client.app.state.quote_service
    client.app.state.quote_service.quotes["600519"] = quote(
        "600519", current_price=1510.0, previous_close=1500.0
    )
    response = client.post(
        "/api/portfolios",
        json={
            "name": "稳健底仓",
            "description": "",
            "capital": 20000.0,
            "instrument_ids": [cn_id],
        },
    )
    assert response.status_code == 201, response.text
    portfolio_id = response.json()["id"]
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
    return portfolio_id, cn_id


def test_portfolio_context_includes_positions(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id, _ = stock_portfolio(client)

    context = client.app.state.ai_context_service.build_portfolio(
        portfolio_id, language="zh-CN"
    )

    assert context["kind"] == "portfolio"
    assert context["portfolio"]["name"] == "稳健底仓"
    assert context["portfolio"]["market_value"] == 3020.0
    assert context["positions"][0]["name"] == "贵州茅台"
    assert context["positions"][0]["quantity"] == 2.0


def test_chat_prefers_portfolio_when_both_given(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id, cn_id = stock_portfolio(client)

    turn = AIChatService(client.app.state.session_factory).prepare_turn(
        message="这个组合现在风险大吗",
        instrument_id=cn_id,
        portfolio_id=portfolio_id,
    )

    assert turn.portfolio is not None
    assert turn.portfolio.id == portfolio_id
    assert turn.instrument is None


def test_portfolio_report_requires_ai_config(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id, _ = stock_portfolio(client)

    response = client.post(f"/api/ai/portfolio/{portfolio_id}/report")

    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "ai_not_configured"
