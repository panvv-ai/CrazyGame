from __future__ import annotations

from datetime import date

from src.crazygame.domain.portfolios import (
    SeriesPoint,
    Trade,
    assert_single_scope,
    cash_balance,
    portfolio_scope,
    positive_streak,
    positions_from_trades,
    time_weighted_series,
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


def _sample_points():
    prices = {
        1: {
            date(2026, 1, 2): 100.0,
            date(2026, 1, 5): 110.0,
            date(2026, 1, 6): 99.0,
        }
    }
    trades = [Trade(1, "buy", date(2026, 1, 2), 10.0, 1000.0, 100.0)]
    return time_weighted_series(
        trades,
        prices,
        [date(2026, 1, 2), date(2026, 1, 5), date(2026, 1, 6)],
        1000.0,
    )


def test_series_ignores_external_cash_flow_when_capital_set():
    points = _sample_points()
    assert [round(point.daily_return, 6) for point in points] == [0.0, 0.1, -0.1]
    assert round(points[-1].value, 4) == 99.0


def test_streak_counts_trailing_positive_days():
    assert positive_streak(_sample_points()) == 0
    rising = [
        SeriesPoint(date(2026, 1, 2), 100.0, 0.0),
        SeriesPoint(date(2026, 1, 5), 101.0, 0.01),
        SeriesPoint(date(2026, 1, 6), 102.0, 0.0099),
    ]
    assert positive_streak(rising) == 2


def test_series_is_deterministic():
    prices = {
        1: {date(2026, 1, 2): 100.0, date(2026, 1, 5): 110.0},
        2: {date(2026, 1, 2): 10.0, date(2026, 1, 5): 9.5},
    }
    trades = [
        Trade(1, "buy", date(2026, 1, 2), 10.0, 1000.0, 100.0),
        Trade(2, "buy", date(2026, 1, 2), 50.0, 500.0, 10.0),
        Trade(1, "sell", date(2026, 1, 5), 4.0, 440.0, 110.0),
    ]
    dates = [date(2026, 1, 2), date(2026, 1, 5)]
    first = time_weighted_series(trades, prices, dates, 1500.0)
    second = time_weighted_series(trades, prices, dates, 1500.0)
    assert first == second


def test_negative_cash_reported():
    trades = [Trade(1, "buy", date(2026, 1, 2), 10.0, 1000.0, 100.0)]
    assert cash_balance(trades, 800.0) == -200.0
