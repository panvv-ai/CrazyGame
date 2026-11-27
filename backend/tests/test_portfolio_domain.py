from __future__ import annotations

from datetime import date

from src.crazygame.domain.portfolios import (
    Trade,
    assert_single_scope,
    portfolio_scope,
    positions_from_trades,
)


def test_cn_stock_and_listed_etf_share_scope():
    assert portfolio_scope("CN", "stock") == "cn"
    assert portfolio_scope("CN", "listed_etf") == "cn"


def test_fund_and_market_scopes_are_distinct():
    assert portfolio_scope("FUND", "open_end_fund") == "fund_open_end"
    assert portfolio_scope("HK", "stock") == "hk"
    assert portfolio_scope("US", "stock") == "us"


def test_mixed_scope_is_rejected():
    class I:
        def __init__(self, market, asset_type):
            self.market = market
            self.asset_type = asset_type

    try:
        assert_single_scope([I("CN", "stock"), I("US", "stock")])
    except ValueError as error:
        assert "share one scope" in str(error)
    else:
        raise AssertionError("mixed scope must raise")


def test_position_average_cost_and_realized_gain():
    trades = [
        Trade(1, "buy", date(2026, 1, 2), 10.0, 1000.0, 100.0),
        Trade(1, "buy", date(2026, 2, 2), 10.0, 1200.0, 120.0),
        Trade(1, "sell", date(2026, 3, 2), 5.0, 700.0, 140.0),
    ]
    position = positions_from_trades(trades)[1]
    assert round(position.quantity, 6) == 15.0
    assert round(position.cost_basis, 6) == 1650.0
    assert round(position.realized, 6) == 150.0
