from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import text

from src.crazygame.core.migrations import migrate_legacy_portfolios
from support import make_client, seed_instruments

LEGACY_SCHEMA = [
    """
    CREATE TABLE holdings (
        id INTEGER PRIMARY KEY,
        instrument_id INTEGER NOT NULL,
        quantity FLOAT NOT NULL,
        average_cost FLOAT NOT NULL,
        note VARCHAR(500) DEFAULT '',
        updated_at DATETIME
    )
    """,
    """
    CREATE TABLE asset_groups (
        id INTEGER PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        description VARCHAR(500) DEFAULT '',
        sort_order INTEGER DEFAULT 0,
        created_at DATETIME,
        updated_at DATETIME
    )
    """,
    """
    CREATE TABLE group_members (
        id INTEGER PRIMARY KEY,
        group_id INTEGER NOT NULL,
        instrument_id INTEGER NOT NULL,
        weight FLOAT NOT NULL
    )
    """,
]


def add_instrument(
    conn, symbol: str, *, market: str = "CN", asset_type: str = "stock"
) -> int:
    conn.execute(
        text(
            "INSERT INTO instruments "
            "(symbol, name, market, asset_type, currency, quote_mode, created_at) "
            "VALUES (:symbol, :symbol, :market, :asset_type, 'CNY', 'realtime', "
            "'2026-01-01 00:00:00')"
        ),
        {"symbol": symbol, "market": market, "asset_type": asset_type},
    )
    return conn.execute(text("SELECT last_insert_rowid()")).scalar()


def prepare_legacy(conn) -> None:
    for statement in LEGACY_SCHEMA:
        conn.execute(text(statement))


def add_holding(conn, instrument_id: int, quantity: float, average_cost: float) -> None:
    conn.execute(
        text(
            "INSERT INTO holdings (instrument_id, quantity, average_cost, note) "
            "VALUES (:instrument_id, :quantity, :average_cost, '')"
        ),
        {
            "instrument_id": instrument_id,
            "quantity": quantity,
            "average_cost": average_cost,
        },
    )


def test_migration_is_idempotent(tmp_path: Path):
    client = make_client(tmp_path)
    with client.app.state.engine.begin() as conn:
        prepare_legacy(conn)
        instrument_id = add_instrument(conn, "600519")
        add_holding(conn, instrument_id, 10.0, 1000.0)
        migrate_legacy_portfolios(conn)
        migrate_legacy_portfolios(conn)
        assert conn.execute(text("SELECT COUNT(*) FROM portfolios")).scalar() == 1
        assert conn.execute(text("SELECT COUNT(*) FROM portfolio_trades")).scalar() == 1


def test_legacy_holding_becomes_portfolio_with_one_trade(tmp_path: Path):
    client = make_client(tmp_path)
    with client.app.state.engine.begin() as conn:
        prepare_legacy(conn)
        instrument_id = add_instrument(conn, "600519")
        add_holding(conn, instrument_id, 10.0, 1000.0)
        migrate_legacy_portfolios(conn)
        row = conn.execute(
            text("SELECT name, scope, currency FROM portfolios")
        ).first()
        assert row[0] == "我的持仓"
        assert row[1] == "cn"
        assert row[2] == "CNY"
        trade = conn.execute(
            text("SELECT side, quantity, price, note FROM portfolio_trades")
        ).first()
        assert trade[0] == "buy"
        assert trade[1] == 10.0
        assert trade[2] == 1000.0
        assert trade[3] == "migrated"


def test_mixed_scope_holdings_split_into_separate_portfolios(tmp_path: Path):
    client = make_client(tmp_path)
    with client.app.state.engine.begin() as conn:
        prepare_legacy(conn)
        cn_id = add_instrument(conn, "600519")
        us_id = add_instrument(conn, "AAPL", market="US")
        add_holding(conn, cn_id, 10.0, 1000.0)
        add_holding(conn, us_id, 5.0, 200.0)
        migrate_legacy_portfolios(conn)
        scopes = [
            row[0]
            for row in conn.execute(
                text("SELECT scope FROM portfolios ORDER BY scope")
            ).fetchall()
        ]
        assert scopes == ["cn", "us"]


def test_legacy_group_becomes_empty_portfolio(tmp_path: Path):
    client = make_client(tmp_path)
    with client.app.state.engine.begin() as conn:
        prepare_legacy(conn)
        instrument_id = add_instrument(conn, "600519")
        conn.execute(
            text(
                "INSERT INTO asset_groups (name, description, sort_order) "
                "VALUES ('Core', '', 0)"
            )
        )
        group_id = conn.execute(text("SELECT last_insert_rowid()")).scalar()
        conn.execute(
            text(
                "INSERT INTO group_members (group_id, instrument_id, weight) "
                "VALUES (:group_id, :instrument_id, 100)"
            ),
            {"group_id": group_id, "instrument_id": instrument_id},
        )
        migrate_legacy_portfolios(conn)

        row = conn.execute(text("SELECT name, scope FROM portfolios")).first()
        assert row[0] == "Core"
        assert row[1] == "cn"
        assert (
            conn.execute(text("SELECT COUNT(*) FROM portfolio_trades")).scalar() == 0
        )


def test_ensure_schema_adds_missing_portfolio_column(tmp_path: Path):
    from src.crazygame.core.config import AppConfig
    from src.crazygame.core.database import build_engine, ensure_schema

    config = AppConfig(
        data_dir=tmp_path,
        database_url=f"sqlite+pysqlite:///{tmp_path / 'schema.db'}",
        encryption_key="schema-test-secret-key-long-enough",
        enable_scheduler=False,
    )
    engine = build_engine(config)
    with engine.begin() as conn:
        # 旧库里的会话表没有组合上下文列
        conn.execute(
            text(
                "CREATE TABLE ai_chat_sessions ("
                "id VARCHAR(64) PRIMARY KEY,"
                "active_instrument_id INTEGER,"
                "title VARCHAR(160) DEFAULT '',"
                "created_at DATETIME,"
                "updated_at DATETIME)"
            )
        )

    ensure_schema(engine)

    with engine.begin() as conn:
        columns = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(ai_chat_sessions)"))
        }
        assert "active_portfolio_id" in columns
    engine.dispose()


def test_transfer_rejects_groups_module(tmp_path: Path):
    client = make_client(tmp_path)
    response = client.post(
        "/api/transfer/export",
        json={"modules": ["groups"], "include_credentials": False, "password": "12345678"},
    )
    assert response.status_code == 400


def test_transfer_roundtrip_portfolios(tmp_path: Path):
    client = make_client(tmp_path, name="source.db")
    cn_id, _ = seed_instruments(client)
    created = client.post(
        "/api/portfolios",
        json={
            "name": "稳健底仓",
            "description": "迁移测试",
            "capital": 20000.0,
            "instrument_ids": [cn_id],
        },
    )
    assert created.status_code == 201, created.text
    portfolio_id = created.json()["id"]
    trade = client.post(
        f"/api/portfolios/{portfolio_id}/trades",
        json={
            "instrument_id": cn_id,
            "side": "buy",
            "trade_date": "2026-11-24",
            "input_mode": "amount",
            "amount": 3000.0,
        },
    )
    assert trade.status_code == 201, trade.text

    exported = client.post(
        "/api/transfer/export",
        json={
            "modules": ["portfolios"],
            "include_credentials": False,
            "password": "12345678",
        },
    )
    assert exported.status_code == 200, exported.text

    other: TestClient = make_client(tmp_path, name="target.db")
    imported = other.post(
        "/api/transfer/import",
        files={
            "file": (
                "bundle.crazygame",
                exported.content,
                "application/octet-stream",
            )
        },
        data={"password": "12345678", "modules": json.dumps(["portfolios"])},
    )
    assert imported.status_code == 200, imported.text

    with other.app.state.session_factory() as db:
        assert db.execute(text("SELECT COUNT(*) FROM portfolios")).scalar() == 1
        assert db.execute(text("SELECT COUNT(*) FROM portfolio_trades")).scalar() == 1


def test_watchlist_order_migration_sorts_newest_first(tmp_path: Path):
    from src.crazygame.core.migrations import normalize_watchlist_order

    client = make_client(tmp_path)
    cn_id, us_id = seed_instruments(client)
    with client.app.state.session_factory() as db:
        db.execute(
            text(
                "INSERT INTO watchlist_items "
                "(instrument_id, kind, sort_order, created_at) "
                "VALUES (:instrument_id, 'stock', 0, '2026-11-01 00:00:00')"
            ),
            {"instrument_id": cn_id},
        )
        db.execute(
            text(
                "INSERT INTO watchlist_items "
                "(instrument_id, kind, sort_order, created_at) "
                "VALUES (:instrument_id, 'stock', 1, '2026-11-20 00:00:00')"
            ),
            {"instrument_id": us_id},
        )
        db.commit()

    engine = client.app.state.session_factory.kw["bind"]
    with engine.begin() as connection:
        connection.execute(
            text("DELETE FROM app_settings WHERE key = 'watchlist_order_v2'")
        )
        normalize_watchlist_order(connection)
    with engine.begin() as connection:
        normalize_watchlist_order(connection)

    items = client.get("/api/watchlist").json()["items"]
    assert [item["symbol"] for item in items] == ["AAPL", "600519"]


def _prepare_subscription_migration(
    client: TestClient, portfolio_id: int, daily_review: dict
) -> None:
    with client.app.state.session_factory() as db:
        db.execute(
            text("UPDATE portfolios SET report_subscribed = 1 WHERE id = :id"),
            {"id": portfolio_id},
        )
        db.execute(
            text(
                "INSERT OR REPLACE INTO app_settings (key, value, updated_at) "
                "VALUES ('daily_review', :value, '2026-11-28 00:00:00')"
            ),
            {"value": json.dumps(daily_review)},
        )
        db.execute(
            text(
                "DELETE FROM app_settings "
                "WHERE key = 'portfolio_subscription_v1'"
            )
        )
        db.commit()


def test_portfolio_subscription_migration_moves_global_push(tmp_path: Path):
    from src.crazygame.core.migrations import migrate_portfolio_subscriptions

    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = client.post(
        "/api/portfolios", json={"name": "订阅", "instrument_ids": [cn_id]}
    ).json()["id"]
    _prepare_subscription_migration(
        client,
        portfolio_id,
        {"enabled": True, "channel_ids": [3, 4], "in_app": True},
    )

    engine = client.app.state.session_factory.kw["bind"]
    with engine.begin() as connection:
        migrate_portfolio_subscriptions(connection)
    with engine.begin() as connection:
        row = connection.execute(
            text(
                "SELECT report_push_enabled, report_push_channel_ids, "
                "report_push_frequency_days FROM portfolios WHERE id = :id"
            ),
            {"id": portfolio_id},
        ).first()
    assert row == (1, "[3, 4]", 1)

    with engine.begin() as connection:
        connection.execute(
            text("UPDATE portfolios SET report_push_enabled = 0 WHERE id = :id"),
            {"id": portfolio_id},
        )
        migrate_portfolio_subscriptions(connection)
        again = connection.execute(
            text(
                "SELECT report_push_enabled FROM portfolios WHERE id = :id"
            ),
            {"id": portfolio_id},
        ).scalar()
    assert again == 0


def test_portfolio_subscription_migration_honors_disabled_global_push(tmp_path: Path):
    from src.crazygame.core.migrations import migrate_portfolio_subscriptions

    client = make_client(tmp_path)
    cn_id, _ = seed_instruments(client)
    portfolio_id = client.post(
        "/api/portfolios", json={"name": "订阅", "instrument_ids": [cn_id]}
    ).json()["id"]
    _prepare_subscription_migration(
        client,
        portfolio_id,
        {"enabled": False, "channel_ids": [3], "in_app": True},
    )

    engine = client.app.state.session_factory.kw["bind"]
    with engine.begin() as connection:
        migrate_portfolio_subscriptions(connection)
    with engine.begin() as connection:
        row = connection.execute(
            text(
                "SELECT report_subscribed, report_push_enabled, "
                "report_push_channel_ids FROM portfolios WHERE id = :id"
            ),
            {"id": portfolio_id},
        ).first()
    assert row == (1, 0, "[3]")


def test_existing_report_inbox_marks_notified_at(tmp_path: Path):
    from src.crazygame.core.migrations import mark_existing_report_notifications
    from src.crazygame.domain.models import InboxMessage, Portfolio, PortfolioReport

    client = make_client(tmp_path)
    with client.app.state.session_factory() as db:
        portfolio = Portfolio(name="旧组合", scope="cn", currency="CNY")
        db.add(portfolio)
        db.flush()
        report = PortfolioReport(
            portfolio_id=portfolio.id,
            trade_date="2026-11-27",
            status="success",
        )
        db.add(report)
        db.add(
            InboxMessage(
                kind="report",
                title=f"{portfolio.name} · 2026-11-27 日报",
                ref_kind="portfolio",
                ref_id=portfolio.id,
            )
        )
        db.commit()
        report_id = report.id

    engine = client.app.state.session_factory.kw["bind"]
    with engine.begin() as connection:
        connection.execute(
            text(
                "DELETE FROM app_settings "
                "WHERE key = 'portfolio_report_notified_v1'"
            )
        )
        mark_existing_report_notifications(connection)
    with engine.begin() as connection:
        notified = connection.execute(
            text("SELECT notified_at FROM portfolio_reports WHERE id = :id"),
            {"id": report_id},
        ).scalar()
    assert notified is not None
