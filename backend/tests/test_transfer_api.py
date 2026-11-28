from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from src.crazygame.api.app import create_app
from src.crazygame.core.config import AppConfig
from src.crazygame.domain.models import (
    Instrument,
    Portfolio,
    PortfolioTrade,
    WatchlistItem,
)


def make_client(tmp_path: Path) -> TestClient:
    app = create_app(
        AppConfig(
            data_dir=tmp_path,
            database_url=f"sqlite+pysqlite:///{tmp_path / 'transfer.db'}",
            encryption_key="transfer-api-test-secret-key-that-is-long-enough",
            enable_scheduler=False,
        )
    )
    client = TestClient(app)
    client.__enter__()
    return client


def seed_items(client: TestClient) -> None:
    with client.app.state.session_factory() as db:
        instrument = Instrument(
            symbol="600519",
            name="贵州茅台",
            market="CN",
            asset_type="stock",
            currency="CNY",
            quote_mode="realtime",
        )
        db.add(instrument)
        db.flush()
        db.add(WatchlistItem(instrument_id=instrument.id, kind="stock", sort_order=0))
        portfolio = Portfolio(
            name="稳健底仓",
            description="",
            scope="cn",
            currency="CNY",
            capital=20000.0,
        )
        db.add(portfolio)
        db.flush()
        db.add(
            PortfolioTrade(
                portfolio_id=portfolio.id,
                instrument_id=instrument.id,
                side="buy",
                trade_date="2026-11-24",
                input_mode="shares",
                amount=2800.0,
                quantity=2.0,
                price=1400.0,
                note="",
            )
        )
        db.commit()


def test_export_selected_modules_without_credentials(tmp_path: Path):
    client = make_client(tmp_path)
    try:
        seed_items(client)
        response = client.post(
            "/api/transfer/export",
            json={
                "modules": ["watchlist", "portfolios"],
                "include_credentials": False,
                "password": "transfer-password",
            },
        )

        assert response.status_code == 200
        outer = json.loads(response.content)
        assert outer["format"] == "crazygame-transfer"
        assert outer["version"] == 1
        assert outer["data"]
    finally:
        client.__exit__(None, None, None)


def test_import_merges_watchlist_and_portfolios(tmp_path: Path):
    (tmp_path / "source").mkdir(exist_ok=True)
    (tmp_path / "target").mkdir(exist_ok=True)
    source = make_client(tmp_path / "source")
    target = make_client(tmp_path / "target")
    try:
        seed_items(source)
        exported = source.post(
            "/api/transfer/export",
            json={
                "modules": ["watchlist", "portfolios"],
                "include_credentials": False,
                "password": "transfer-password",
            },
        )
        imported = target.post(
            "/api/transfer/import",
            data={
                "password": "transfer-password",
                "modules": json.dumps(["watchlist", "portfolios"]),
            },
            files={
                "file": (
                    "CrazyGame.crazygame",
                    exported.content,
                    "application/octet-stream",
                )
            },
        )

        assert imported.status_code == 200
        assert imported.json()["ok"] is True
        assert len(target.get("/api/watchlist").json()["items"]) == 1
        assert len(target.get("/api/portfolios").json()["items"]) == 1
    finally:
        source.__exit__(None, None, None)
        target.__exit__(None, None, None)


def test_wrong_transfer_password_is_rejected(tmp_path: Path):
    client = make_client(tmp_path)
    try:
        seed_items(client)
        exported = client.post(
            "/api/transfer/export",
            json={
                "modules": ["watchlist"],
                "include_credentials": False,
                "password": "correct-password",
            },
        )
        imported = client.post(
            "/api/transfer/import",
            data={"password": "wrong-password", "modules": '["watchlist"]'},
            files={"file": ("CrazyGame.crazygame", exported.content)},
        )

        assert imported.status_code == 400
    finally:
        client.__exit__(None, None, None)


def test_portfolio_subscription_config_survives_transfer(tmp_path: Path):
    (tmp_path / "source").mkdir(exist_ok=True)
    (tmp_path / "target").mkdir(exist_ok=True)
    source = make_client(tmp_path / "source")
    target = make_client(tmp_path / "target")
    try:
        seed_items(source)
        channel = source.post(
            "/api/channels",
            json={
                "name": "飞书",
                "type": "feishu",
                "config": {"webhook_url": "https://example.com/hook"},
                "enabled": True,
            },
        )
        assert channel.status_code == 201, channel.text
        channel_id = channel.json()["id"]
        portfolio_id = source.get("/api/portfolios").json()["items"][0]["id"]
        source.put(
            f"/api/portfolios/{portfolio_id}", json={"report_subscribed": True}
        )
        configured = source.put(
            f"/api/portfolios/{portfolio_id}/subscription",
            json={
                "push_enabled": True,
                "channel_ids": [channel_id],
                "frequency_days": 7,
            },
        )
        assert configured.status_code == 200, configured.text

        exported = source.post(
            "/api/transfer/export",
            json={
                "modules": ["portfolios"],
                "include_credentials": True,
                "password": "transfer-password",
            },
        )
        assert exported.status_code == 200, exported.text
        imported = target.post(
            "/api/transfer/import",
            data={
                "password": "transfer-password",
                "modules": json.dumps(["portfolios"]),
            },
            files={
                "file": (
                    "CrazyGame.crazygame",
                    exported.content,
                    "application/octet-stream",
                )
            },
        )
        assert imported.status_code == 200, imported.text

        portfolios = target.get("/api/portfolios").json()["items"]
        assert len(portfolios) == 1
        subscription = portfolios[0]["subscription"]
        assert subscription["push_enabled"] is True
        assert subscription["frequency_days"] == 7
        assert len(subscription["channel_ids"]) == 1
        channels = target.get("/api/channels").json()["items"]
        assert [item["name"] for item in channels] == ["飞书"]
    finally:
        source.__exit__(None, None, None)
        target.__exit__(None, None, None)
