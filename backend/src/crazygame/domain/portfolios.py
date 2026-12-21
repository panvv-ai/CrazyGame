from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Iterable, Protocol, Sequence


class ScopedInstrument(Protocol):
    """组合校验所需的最小标的接口，避免领域逻辑依赖 ORM 实现。"""

    market: str
    asset_type: str


def portfolio_scope(market: str, asset_type: str) -> str:
    """把标的映射为组合 scope。

    A 股与场内 ETF 共用同一个交易时钟和币种，因此同属 ``cn``；港股、美股与
    场外基金各自独立成组。
    """
    if asset_type == "open_end_fund":
        return "fund_open_end"
    if asset_type == "listed_etf":
        if market != "CN":
            raise ValueError("unsupported portfolio scope")
        return "cn"
    if asset_type == "stock" and market in {"CN", "HK", "US"}:
        return market.lower()
    raise ValueError("unsupported portfolio scope")


def assert_single_scope(instruments: Iterable[ScopedInstrument]) -> str:
    """校验全部成员同属一个 scope，并返回该 scope。"""
    scopes = {portfolio_scope(item.market, item.asset_type) for item in instruments}
    if len(scopes) != 1:
        raise ValueError("portfolio members must share one scope")
    return scopes.pop()


QTY_EPSILON = 1e-6
AMOUNT_CENT_TOLERANCE = 0.005


@dataclass(frozen=True)
class Trade:
    """一笔调仓流水；数量、金额与成交价在落库前已确定。"""

    instrument_id: int
    side: str
    trade_date: date
    quantity: float
    amount: float
    price: float
    trade_id: int = 0


@dataclass
class Position:
    """由流水推导出的当前持仓。"""

    instrument_id: int
    quantity: float = 0.0
    cost_basis: float = 0.0
    realized: float = 0.0

    @property
    def average_cost(self) -> float:
        return self.cost_basis / self.quantity if self.quantity > 0 else 0.0


@dataclass
class SeriesPoint:
    """组合收益曲线上的一个交易日。"""

    date: date
    value: float
    daily_return: float = 0.0


def positions_from_trades(trades: Sequence[Trade]) -> dict[int, Position]:
    """按移动加权成本把流水还原成持仓。

    卖出数量超过当前持有量时抛 ``ValueError``，任何路径都不允许产生负持仓。
    """
    positions: dict[int, Position] = {}
    for trade in sorted(trades, key=lambda item: (item.trade_date, item.trade_id)):
        position = positions.setdefault(
            trade.instrument_id,
            Position(instrument_id=trade.instrument_id),
        )
        if trade.side == "buy":
            position.quantity += trade.quantity
            position.cost_basis += trade.amount
            continue
        if trade.side != "sell":
            raise ValueError(f"unsupported trade side: {trade.side}")
        if trade.quantity > position.quantity + QTY_EPSILON:
            raise ValueError(f"insufficient position: {trade.instrument_id}")
        remaining = position.quantity - trade.quantity
        if remaining <= QTY_EPSILON:
            position.realized += trade.amount - position.cost_basis
            position.quantity = 0.0
            position.cost_basis = 0.0
        else:
            cost_sold = position.cost_basis * (trade.quantity / position.quantity)
            position.quantity = remaining
            position.cost_basis -= cost_sold
            position.realized += trade.amount - cost_sold
    return positions


def cash_balance(trades: Sequence[Trade], capital: float | None) -> float:
    """剩余现金；未设置本金时不计算现金，恒为 0。"""
    if capital is None:
        return 0.0
    cents = round(float(capital) * 100)
    for trade in trades:
        trade_cents = round(float(trade.amount) * 100)
        if trade.side == "buy":
            cents -= trade_cents
        elif trade.side == "sell":
            cents += trade_cents
    return cents / 100.0


def _price_at(history: dict[date, float], day: date) -> float | None:
    """取 ``day`` 当日或之前最近的收盘价。"""
    candidates = [point_date for point_date in history if point_date <= day]
    if not candidates:
        return None
    return history[max(candidates)]


def time_weighted_series(
    trades: Sequence[Trade],
    prices: dict[int, dict[date, float]],
    dates: Sequence[date],
    capital: float | None,
) -> list[SeriesPoint]:
    """把流水逐日重放成时间加权收益曲线，起点固定为 100。

    设置本金时买入只是现金与持仓之间的内部转移，不计外部现金流；未设本金时
    买入记为流入、卖出记为流出，并按日剔除，避免注资抬高收益率。
    """
    ordered_dates = sorted({day for day in dates})
    output: list[SeriesPoint] = []
    previous_total: float | None = None
    for day in ordered_dates:
        active = [trade for trade in trades if trade.trade_date <= day]
        positions = positions_from_trades(active)
        market_value = 0.0
        for instrument_id, position in positions.items():
            price = _price_at(prices.get(instrument_id, {}), day)
            if price is None:
                continue
            market_value += position.quantity * price
        total = market_value + cash_balance(active, capital)

        if previous_total is None:
            output.append(SeriesPoint(date=day, value=100.0, daily_return=0.0))
            previous_total = total
            continue

        flow = 0.0
        if capital is None:
            for trade in active:
                if trade.trade_date != day:
                    continue
                flow += trade.amount if trade.side == "buy" else -trade.amount

        if previous_total <= 0:
            daily_return = 0.0
            value = output[-1].value
        else:
            daily_return = (total - flow) / previous_total - 1.0
            value = output[-1].value * (1.0 + daily_return)
        output.append(SeriesPoint(date=day, value=value, daily_return=daily_return))
        previous_total = total
    return output


def positive_streak(points: Sequence[SeriesPoint]) -> int:
    """从最后一个交易日往前数连续正收益的天数。"""
    streak = 0
    for point in reversed(list(points)):
        if point.daily_return > 0:
            streak += 1
        else:
            break
    return streak
