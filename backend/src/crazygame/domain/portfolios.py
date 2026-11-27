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


@dataclass(frozen=True)
class Trade:
    """一笔调仓流水；数量、金额与成交价在落库前已确定。"""

    instrument_id: int
    side: str
    trade_date: date
    quantity: float
    amount: float
    price: float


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
    for trade in sorted(trades, key=lambda item: item.trade_date):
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
        if trade.quantity > position.quantity + 1e-9:
            raise ValueError(f"insufficient position: {trade.instrument_id}")
        average = position.average_cost
        position.quantity -= trade.quantity
        position.cost_basis -= average * trade.quantity
        position.realized += (trade.price - average) * trade.quantity
        if abs(position.quantity) < 1e-9:
            position.quantity = 0.0
            position.cost_basis = 0.0
    return positions
