from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from sqlalchemy import func, select

from src.crazygame.domain.models import Instrument, Portfolio, PortfolioTrade
from src.crazygame.domain.portfolios import (
    AMOUNT_CENT_TOLERANCE,
    QTY_EPSILON,
    Trade,
    assert_single_scope,
    cash_balance,
    portfolio_scope,
    positive_streak,
    positions_from_trades,
    time_weighted_series,
)

CURRENCY_BY_SCOPE = {
    "cn": "CNY",
    "hk": "HKD",
    "us": "USD",
    "fund_open_end": "CNY",
}

STREAK_DAYS = 60
SERIES_LOOKBACK_DAYS = 3650


class PortfolioError(ValueError):
    """组合业务校验失败，路由层据此返回 422 与错误码。"""


class PortfolioService:
    """把交易流水换算成持仓、市值、盈亏与收益曲线。"""

    def __init__(self, session_factory, quote_service, report_time: str = "16:30"):
        self.session_factory = session_factory
        self.quote_service = quote_service
        self.report_time = report_time
        self._points_cache: dict[tuple[int, int], list] = {}

    def _daily_points(self, instrument, days: int) -> list:
        """同一请求内同一标的只取一次日线，避免多组合重复拉取。"""
        key = (instrument.id, days)
        cached = self._points_cache.get(key)
        if cached is None:
            cached = self.quote_service.fetch_daily_points(instrument, days=days)
            self._points_cache[key] = cached
        return cached

    # -- 流水与定价 -------------------------------------------------
    def trade_rows(self, db, portfolio_id: int) -> list[PortfolioTrade]:
        return list(
            db.scalars(
                select(PortfolioTrade)
                .where(PortfolioTrade.portfolio_id == portfolio_id)
                .order_by(PortfolioTrade.trade_date.asc(), PortfolioTrade.id.asc())
            ).all()
        )

    def _to_trade(self, row: PortfolioTrade) -> Trade:
        return Trade(
            instrument_id=row.instrument_id,
            side=row.side,
            trade_date=date.fromisoformat(row.trade_date),
            quantity=row.quantity,
            amount=row.amount or 0.0,
            price=row.price,
            trade_id=row.id or 0,
        )

    def price_for(self, instrument: Instrument, trade_date: date) -> tuple[float, date]:
        """取调仓日收盘价；缺失时回退到此前最近一天，再回退到最早一天。"""
        points = self._daily_points(instrument, SERIES_LOOKBACK_DAYS)
        usable = [(day, price) for day, price in points if price and price > 0]
        if not usable:
            raise PortfolioError("price_unavailable")
        for day, price in usable:
            if day == trade_date:
                return price, day
        earlier = [(day, price) for day, price in usable if day <= trade_date]
        if earlier:
            priced_at, price = max(earlier, key=lambda item: item[0])
            return price, priced_at
        earliest = min(usable, key=lambda item: item[0])
        return earliest[1], earliest[0]

    # -- 指标 -------------------------------------------------------
    def _series(self, portfolio: Portfolio, rows: list[PortfolioTrade], days: int):
        instruments = {row.instrument_id: row.instrument for row in rows}
        histories: dict[int, list] = {}
        pending = []
        for instrument_id, instrument in instruments.items():
            cached = self._points_cache.get((instrument_id, days))
            if cached is None:
                pending.append((instrument_id, instrument))
            else:
                histories[instrument_id] = cached
        if pending:
            with ThreadPoolExecutor(max_workers=min(8, len(pending))) as pool:
                futures = {
                    pool.submit(self._daily_points, instrument, days): instrument_id
                    for instrument_id, instrument in pending
                }
                for future, instrument_id in futures.items():
                    try:
                        histories[instrument_id] = future.result()
                    except Exception:
                        histories[instrument_id] = []
        prices = {
            instrument_id: {
                day: price for day, price in points if price and price > 0
            }
            for instrument_id, points in histories.items()
        }
        all_dates = sorted({day for history in prices.values() for day in history})
        trades = [self._to_trade(row) for row in rows]
        if trades:
            first_trade = min(trade.trade_date for trade in trades)
            all_dates = [day for day in all_dates if day >= first_trade]
        if not all_dates:
            return []
        return time_weighted_series(
            trades,
            prices,
            all_dates,
            portfolio.capital,
        )

    def _subscription(self, portfolio: Portfolio) -> dict:
        try:
            channel_ids = json.loads(portfolio.report_push_channel_ids or "[]")
        except (TypeError, ValueError):
            channel_ids = []
        return {
            "in_app": True,
            "push_enabled": bool(portfolio.report_push_enabled),
            "channel_ids": channel_ids if isinstance(channel_ids, list) else [],
            "frequency_days": portfolio.report_push_frequency_days or 1,
            "last_pushed_on": portfolio.report_last_pushed_on,
            "report_time": self.report_time,
        }

    def _metrics(
        self,
        portfolio: Portfolio,
        rows: list[PortfolioTrade],
        quotes,
        *,
        include_streak: bool = True,
    ) -> dict:
        trades = [self._to_trade(row) for row in rows]
        positions = positions_from_trades(trades)
        instruments = {}
        for row in rows:
            instruments.setdefault(row.instrument_id, row.instrument)

        market_value = 0.0
        day_change = 0.0
        unrealized = 0.0
        cost_basis = 0.0
        realized = sum(position.realized for position in positions.values())
        for instrument_id, position in positions.items():
            if position.quantity <= 0:
                continue
            instrument = instruments[instrument_id]
            quote = quotes.get((instrument.symbol, instrument.market))
            if quote is None or quote.current_price is None:
                continue
            value = position.quantity * quote.current_price
            market_value += value
            unrealized += value - position.cost_basis
            cost_basis += position.cost_basis
            if quote.previous_close:
                day_change += position.quantity * (
                    quote.current_price - quote.previous_close
                )

        cash = cash_balance(trades, portfolio.capital)
        total_value = market_value + cash
        total_pnl = unrealized + realized
        base = market_value - day_change

        return {
            "id": portfolio.id,
            "name": portfolio.name,
            "description": portfolio.description,
            "scope": portfolio.scope,
            "currency": portfolio.currency,
            "capital": portfolio.capital,
            "report_subscribed": portfolio.report_subscribed,
            "subscription": self._subscription(portfolio),
            "created_at": portfolio.created_at.isoformat(timespec="seconds"),
            "market_value": round(market_value, 2),
            "total_value": round(total_value, 2),
            "cash": round(cash, 2),
            "cash_overdrawn": cash < 0,
            "position_ratio": round(market_value / total_value, 4)
            if total_value > 0
            else None,
            "day_change": round(day_change, 2),
            "day_change_pct": round(day_change / base * 100, 4) if base > 0 else None,
            "total_pnl": round(total_pnl, 2),
            "total_pnl_pct": round(total_pnl / cost_basis * 100, 4)
            if cost_basis > 0
            else None,
            "realized_pnl": round(realized, 2),
            "invested": round(cost_basis, 2),
            "streak": positive_streak(self._series(portfolio, rows, STREAK_DAYS))
            if include_streak
            else 0,
            "position_count": sum(
                1 for position in positions.values() if position.quantity > 0
            ),
        }

    def summary(self, db, portfolio: Portfolio, *, include_streak: bool = True) -> dict:
        rows = self.trade_rows(db, portfolio.id)
        quotes = (
            self.quote_service.fetch_quotes(
                list({row.instrument_id: row.instrument for row in rows}.values())
            )
            if rows
            else {}
        )
        return self._metrics(portfolio, rows, quotes, include_streak=include_streak)

    def detail(self, db, portfolio: Portfolio) -> dict:
        rows = self.trade_rows(db, portfolio.id)
        instruments = list({row.instrument_id: row.instrument for row in rows}.values())
        quotes = self.quote_service.fetch_quotes(instruments) if instruments else {}
        payload = self._metrics(portfolio, rows, quotes)

        positions = positions_from_trades([self._to_trade(row) for row in rows])
        instrument_by_id = {
            row.instrument_id: row.instrument for row in rows
        }
        total_value = payload["market_value"] or 0.0
        items = []
        for instrument_id, position in positions.items():
            if position.quantity <= 0:
                continue
            instrument = instrument_by_id[instrument_id]
            quote = quotes.get((instrument.symbol, instrument.market))
            current_price = quote.current_price if quote else None
            value = (
                position.quantity * current_price
                if current_price is not None
                else None
            )
            items.append(
                {
                    "instrument_id": instrument_id,
                    "symbol": instrument.symbol,
                    "name": instrument.name,
                    "market": instrument.market,
                    "asset_type": instrument.asset_type,
                    "quantity": round(position.quantity, 6),
                    "average_cost": round(position.average_cost, 6),
                    "current_price": current_price,
                    "market_value": round(value, 2) if value is not None else None,
                    "unrealized_pnl": round(value - position.cost_basis, 2)
                    if value is not None
                    else None,
                    "weight": round(value / total_value, 4)
                    if value is not None and total_value > 0
                    else None,
                    "quote": quote.as_dict() if quote else None,
                }
            )
        items.sort(key=lambda item: item["market_value"] or 0.0, reverse=True)

        payload["positions"] = items
        payload["trades"] = [
            self.trade_dict(row) for row in sorted(
                rows, key=lambda row: (row.trade_date, row.id), reverse=True
            )
        ]
        return payload

    def series(self, db, portfolio: Portfolio, days: int) -> list[dict]:
        rows = self.trade_rows(db, portfolio.id)
        return [
            {
                "date": point.date.isoformat(),
                "value": round(point.value, 4),
                "daily_return": round(point.daily_return, 6),
            }
            for point in self._series(portfolio, rows, days)
        ]

    def trade_dict(self, row: PortfolioTrade, priced_at: str | None = None) -> dict:
        return {
            "id": row.id,
            "instrument_id": row.instrument_id,
            "name": row.instrument.name,
            "symbol": row.instrument.symbol,
            "asset_type": row.instrument.asset_type,
            "side": row.side,
            "trade_date": row.trade_date,
            "input_mode": row.input_mode,
            "quantity": round(row.quantity, 6),
            "amount": round(row.amount, 2) if row.amount is not None else None,
            "price": row.price,
            "note": row.note,
            "priced_at": priced_at or row.trade_date,
        }

    # -- 写入 -------------------------------------------------------
    def create(
        self,
        db,
        *,
        name: str,
        description: str,
        instrument_ids: list[int],
        capital: float | None,
        scope: str | None,
    ) -> Portfolio:
        instruments = []
        if instrument_ids:
            instruments = list(
                db.scalars(
                    select(Instrument).where(Instrument.id.in_(instrument_ids))
                ).all()
            )
            if len(instruments) != len(set(instrument_ids)):
                raise PortfolioError("instrument_not_found")
        if instruments:
            try:
                resolved = assert_single_scope(instruments)
            except ValueError as error:
                raise PortfolioError("mixed_scope") from error
        else:
            resolved = scope or ""
        if resolved and resolved not in CURRENCY_BY_SCOPE:
            raise PortfolioError("unsupported_scope")

        order = (
            max(
                (row.sort_order for row in db.scalars(select(Portfolio)).all()),
                default=-1,
            )
            + 1
        )
        portfolio = Portfolio(
            name=name,
            description=description,
            scope=resolved,
            currency=CURRENCY_BY_SCOPE.get(resolved, "CNY"),
            capital=capital,
            sort_order=order,
        )
        db.add(portfolio)
        db.commit()
        db.refresh(portfolio)
        return portfolio

    def add_trade(
        self,
        db,
        portfolio: Portfolio,
        *,
        instrument_id: int,
        side: str,
        trade_date: str,
        input_mode: str,
        amount: float | None,
        quantity: float | None,
        note: str,
        price_override: float | None = None,
        close_position: bool = False,
    ) -> dict:
        instrument = db.get(Instrument, instrument_id)
        if instrument is None:
            raise PortfolioError("instrument_not_found")
        resolved_scope = portfolio_scope(instrument.market, instrument.asset_type)
        if resolved_scope != portfolio.scope:
            existing_trades = db.scalar(
                select(func.count())
                .select_from(PortfolioTrade)
                .where(PortfolioTrade.portfolio_id == portfolio.id)
            )
            if existing_trades:
                raise PortfolioError("scope_mismatch")
            portfolio.scope = resolved_scope
            portfolio.currency = CURRENCY_BY_SCOPE[resolved_scope]

        try:
            moment = date.fromisoformat(trade_date)
        except ValueError as error:
            raise PortfolioError("invalid_trade_date") from error

        if price_override is not None:
            if price_override <= 0:
                raise PortfolioError("invalid_trade_price")
            price = float(price_override)
            priced_at = moment
        else:
            price, priced_at = self.price_for(instrument, moment)

        existing_rows = self.trade_rows(db, portfolio.id)
        ledger = [self._to_trade(row) for row in existing_rows]

        available_qty = 0.0
        if side == "sell":
            prior = [item for item in ledger if item.trade_date <= moment]
            prior_positions = positions_from_trades(prior)
            prior_pos = prior_positions.get(instrument_id)
            available_qty = prior_pos.quantity if prior_pos else 0.0

        is_close = bool(close_position) and side == "sell"
        if is_close:
            if available_qty <= QTY_EPSILON:
                raise PortfolioError("insufficient_position")
            resolved_quantity = available_qty
            resolved_amount = round(resolved_quantity * price, 2)
        elif input_mode == "amount":
            if not amount or amount <= 0:
                raise PortfolioError("amount_required")
            resolved_amount = round(float(amount), 2)
            if side == "sell" and available_qty > QTY_EPSILON:
                full_value_cents = round(available_qty * price, 2)
                if abs(resolved_amount - full_value_cents) <= AMOUNT_CENT_TOLERANCE:
                    resolved_quantity = available_qty
                    resolved_amount = full_value_cents
                else:
                    resolved_quantity = round(resolved_amount / price, 6)
            else:
                resolved_quantity = round(resolved_amount / price, 6)
        else:
            if not quantity or quantity <= 0:
                raise PortfolioError("quantity_required")
            qty_val = float(quantity)
            if (
                side == "sell"
                and available_qty > QTY_EPSILON
                and abs(qty_val - available_qty) <= QTY_EPSILON
            ):
                resolved_quantity = available_qty
            else:
                resolved_quantity = round(qty_val, 6)
            resolved_amount = round(resolved_quantity * price, 2)

        candidate_id = max((row.id or 0 for row in existing_rows), default=0) + 1
        candidate = Trade(
            instrument_id=instrument_id,
            side=side,
            trade_date=moment,
            quantity=resolved_quantity,
            amount=resolved_amount,
            price=price,
            trade_id=candidate_id,
        )
        try:
            positions_from_trades([*ledger, candidate])
        except ValueError as error:
            raise PortfolioError("insufficient_position") from error

        row = PortfolioTrade(
            portfolio_id=portfolio.id,
            instrument_id=instrument_id,
            side=side,
            trade_date=moment.isoformat(),
            input_mode=input_mode,
            amount=resolved_amount,
            quantity=resolved_quantity,
            price=price,
            note=note,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
        row.instrument = instrument
        return self.trade_dict(row, priced_at=priced_at.isoformat())

    def rollback_trade(self, db, portfolio: Portfolio, trade_id: int) -> dict:
        """原子回滚指定流水及其之后的全部流水，确保账本成本与现金严格一致。"""
        ordered = self.trade_rows(db, portfolio.id)
        target_index = next(
            (idx for idx, item in enumerate(ordered) if item.id == trade_id),
            None,
        )
        if target_index is None:
            raise PortfolioError("trade_not_found")
        to_remove = ordered[target_index:]
        remaining = ordered[:target_index]
        try:
            positions_from_trades([self._to_trade(item) for item in remaining])
        except ValueError as error:
            raise PortfolioError("invalid_ledger") from error
        removed_ids = [item.id for item in to_remove]
        for item in to_remove:
            db.delete(item)
        db.commit()
        return {
            "ok": True,
            "rolled_back_count": len(removed_ids),
            "rolled_back_ids": removed_ids,
        }

    def delete_trade(self, db, portfolio: Portfolio, trade_id: int) -> None:
        """删除一笔流水；删除后账本不成立时整体回滚，不留半截数据。"""
        row = db.get(PortfolioTrade, trade_id)
        if row is None or row.portfolio_id != portfolio.id:
            raise PortfolioError("trade_not_found")
        db.delete(row)
        db.flush()
        try:
            positions_from_trades(
                [self._to_trade(item) for item in self.trade_rows(db, portfolio.id)]
            )
        except ValueError as error:
            db.rollback()
            raise PortfolioError("invalid_ledger") from error
        db.commit()
