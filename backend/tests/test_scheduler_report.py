from __future__ import annotations

from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import select

from src.crazygame.domain.models import AppSetting, InboxMessage, Portfolio, PortfolioReport
from src.crazygame.services.scheduler import (
    build_scheduler,
    catch_up_daily_reports,
    generate_portfolio_reports,
)
from support import make_client, quote, seed_instruments

SHANGHAI = ZoneInfo("Asia/Shanghai")


def stock_portfolio(client, *, subscribed: bool) -> int:
    cn_id, _ = seed_instruments(client)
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
    with client.app.state.session_factory() as db:
        db.get(Portfolio, portfolio_id).report_subscribed = subscribed
        db.commit()
    return portfolio_id


def inbox_rows(client) -> list[InboxMessage]:
    with client.app.state.session_factory() as db:
        return list(db.scalars(select(InboxMessage)).all())


def test_scheduler_registers_report_jobs_at_1630(tmp_path: Path):
    client = make_client(tmp_path)
    scheduler = build_scheduler(client.app)

    job = scheduler.get_job("portfolio_report")
    assert job is not None
    trigger = str(job.trigger)
    assert "hour='16'" in trigger
    assert "minute='30'" in trigger
    assert scheduler.get_job("portfolio_report_retry") is not None


def test_generated_report_creates_inbox_message(tmp_path: Path):
    client = make_client(tmp_path)
    portfolio_id = stock_portfolio(client, subscribed=True)

    generate_portfolio_reports(
        client.app, now=datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI)
    )

    rows = inbox_rows(client)
    assert len(rows) == 1
    assert rows[0].kind == "report"
    assert rows[0].ref_id == portfolio_id
    assert rows[0].read_at is None


def test_retry_does_not_duplicate_messages(tmp_path: Path):
    client = make_client(tmp_path)
    stock_portfolio(client, subscribed=True)

    generate_portfolio_reports(
        client.app, now=datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI)
    )
    generate_portfolio_reports(
        client.app, now=datetime(2026, 11, 27, 16, 38, tzinfo=SHANGHAI)
    )

    assert len(inbox_rows(client)) == 1


def test_non_trading_day_skips_generation(tmp_path: Path):
    client = make_client(tmp_path)
    stock_portfolio(client, subscribed=True)

    generate_portfolio_reports(
        client.app, now=datetime(2026, 11, 28, 16, 30, tzinfo=SHANGHAI)
    )

    assert inbox_rows(client) == []
    with client.app.state.session_factory() as db:
        from src.crazygame.domain.models import PortfolioReport

        assert db.scalars(select(PortfolioReport)).all() == []


def test_legacy_global_switch_no_longer_skips_generation(tmp_path: Path):
    client = make_client(tmp_path)
    stock_portfolio(client, subscribed=True)
    with client.app.state.session_factory() as db:
        db.add(
            AppSetting(
                key="daily_review",
                value='{"enabled": false, "channel_ids": []}',
            )
        )
        db.commit()

    generate_portfolio_reports(
        client.app, now=datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI)
    )

    assert len(inbox_rows(client)) == 1


def test_generated_report_marks_notified_at(tmp_path: Path):
    client = make_client(tmp_path)
    stock_portfolio(client, subscribed=True)

    generate_portfolio_reports(
        client.app, now=datetime(2026, 11, 27, 16, 30, tzinfo=SHANGHAI)
    )

    with client.app.state.session_factory() as db:
        row = db.scalars(select(PortfolioReport)).first()
        assert row is not None
        assert row.notified_at is not None


def test_startup_catch_up_generates_today_after_report_time(tmp_path: Path):
    client = make_client(tmp_path)
    stock_portfolio(client, subscribed=True)

    catch_up_daily_reports(
        client.app, now=datetime(2026, 11, 27, 17, 0, tzinfo=SHANGHAI)
    )

    assert len(inbox_rows(client)) == 1


def test_startup_catch_up_does_nothing_before_report_time(tmp_path: Path):
    client = make_client(tmp_path)
    stock_portfolio(client, subscribed=True)

    catch_up_daily_reports(
        client.app, now=datetime(2026, 11, 27, 16, 0, tzinfo=SHANGHAI)
    )

    assert inbox_rows(client) == []
