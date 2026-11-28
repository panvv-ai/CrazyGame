from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import text

from src.crazygame.domain.portfolios import portfolio_scope

CURRENCY_BY_SCOPE = {
    "cn": "CNY",
    "hk": "HKD",
    "us": "USD",
    "fund_open_end": "CNY",
}


def _now() -> str:
    return datetime.utcnow().isoformat(sep=" ")


def _has_table(connection, name: str) -> bool:
    row = connection.execute(
        text("SELECT name FROM sqlite_master WHERE type='table' AND name=:name"),
        {"name": name},
    ).first()
    return row is not None


def _insert_portfolio(connection, *, name, description, scope, sort_order) -> int:
    connection.execute(
        text(
            "INSERT INTO portfolios "
            "(name, description, scope, currency, capital, report_subscribed, "
            " sort_order, created_at) "
            "VALUES (:name, :description, :scope, :currency, NULL, 0, :sort_order, :created_at)"
        ),
        {
            "name": name,
            "description": description,
            "scope": scope,
            "currency": CURRENCY_BY_SCOPE[scope],
            "sort_order": sort_order,
            "created_at": _now(),
        },
    )
    return connection.execute(text("SELECT last_insert_rowid()")).scalar()


def _insert_trade(
    connection,
    *,
    portfolio_id: int,
    instrument_id: int,
    trade_date: str,
    amount: float,
    quantity: float,
    price: float,
    note: str,
) -> None:
    connection.execute(
        text(
            "INSERT INTO portfolio_trades "
            "(portfolio_id, instrument_id, side, trade_date, input_mode, amount, "
            " quantity, price, note, created_at) "
            "VALUES (:portfolio_id, :instrument_id, 'buy', :trade_date, 'shares', "
            " :amount, :quantity, :price, :note, :created_at)"
        ),
        {
            "portfolio_id": portfolio_id,
            "instrument_id": instrument_id,
            "trade_date": trade_date,
            "amount": amount,
            "quantity": quantity,
            "price": price,
            "note": note,
            "created_at": _now(),
        },
    )


def normalize_watchlist_order(connection) -> None:
    """一次性把自选顺序改为“新加的在最前”，让 sort_order 直接等于展示顺序。"""
    if not _has_table(connection, "watchlist_items"):
        return
    if not _has_table(connection, "app_settings"):
        return
    marker = connection.execute(
        text("SELECT value FROM app_settings WHERE key = 'watchlist_order_v2'")
    ).first()
    if marker is not None:
        return
    rows = connection.execute(
        text("SELECT id FROM watchlist_items ORDER BY created_at DESC, id DESC")
    ).fetchall()
    for index, (item_id,) in enumerate(rows):
        connection.execute(
            text("UPDATE watchlist_items SET sort_order = :order WHERE id = :id"),
            {"order": index, "id": item_id},
        )
    connection.execute(
        text(
            "INSERT INTO app_settings (key, value, updated_at) "
            "VALUES ('watchlist_order_v2', 'true', :updated_at)"
        ),
        {"updated_at": _now()},
    )


def migrate_legacy_portfolios(connection) -> None:
    """把旧的持仓与加权组合迁移成组合与流水。

    幂等：只要 `portfolios` 里已有任何记录就整体跳过。旧表保留只读，不做删除。
    """
    if not (_has_table(connection, "holdings") or _has_table(connection, "asset_groups")):
        return
    if not _has_table(connection, "portfolios"):
        return
    if connection.execute(text("SELECT COUNT(*) FROM portfolios")).scalar():
        return

    today = date.today().isoformat()
    order = 0

    if _has_table(connection, "holdings"):
        rows = connection.execute(
            text(
                "SELECT h.instrument_id, h.quantity, h.average_cost, "
                "       i.market, i.asset_type "
                "FROM holdings h JOIN instruments i ON i.id = h.instrument_id"
            )
        ).fetchall()
        by_scope: dict[str, list[tuple[int, float, float]]] = {}
        for instrument_id, quantity, average_cost, market, asset_type in rows:
            try:
                scope = portfolio_scope(market, asset_type)
            except ValueError:
                continue
            by_scope.setdefault(scope, []).append(
                (instrument_id, float(quantity), float(average_cost))
            )
        multiple = len(by_scope) > 1
        for scope, items in sorted(by_scope.items()):
            portfolio_id = _insert_portfolio(
                connection,
                name=f"我的持仓 · {scope}" if multiple else "我的持仓",
                description="由旧持仓自动迁移",
                scope=scope,
                sort_order=order,
            )
            order += 1
            for instrument_id, quantity, average_cost in items:
                _insert_trade(
                    connection,
                    portfolio_id=portfolio_id,
                    instrument_id=instrument_id,
                    trade_date=today,
                    amount=quantity * average_cost,
                    quantity=quantity,
                    price=average_cost,
                    note="migrated",
                )

    if _has_table(connection, "asset_groups") and _has_table(
        connection, "group_members"
    ):
        rows = connection.execute(
            text(
                "SELECT g.id, g.name, g.description, m.instrument_id, m.weight, "
                "       i.market, i.asset_type "
                "FROM asset_groups g "
                "JOIN group_members m ON m.group_id = g.id "
                "JOIN instruments i ON i.id = m.instrument_id "
                "ORDER BY g.id, m.id"
            )
        ).fetchall()
        grouped: dict[int, dict] = {}
        for group_id, name, description, instrument_id, weight, market, asset_type in rows:
            bucket = grouped.setdefault(
                group_id,
                {"name": str(name), "description": str(description or ""), "members": []},
            )
            try:
                scope = portfolio_scope(market, asset_type)
            except ValueError:
                continue
            bucket["members"].append((int(instrument_id), float(weight), scope))

        for payload in grouped.values():
            members = payload["members"]
            if not members:
                continue
            scopes = {member[2] for member in members}
            if len(scopes) != 1:
                continue
            scope = scopes.pop()
            _insert_portfolio(
                connection,
                name=payload["name"],
                description=payload["description"] or "由旧加权组合迁移，请重新录入持仓",
                scope=scope,
                sort_order=order,
            )
            order += 1
