from __future__ import annotations

import json
from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from src.crazygame.api.dependencies import get_session
from src.crazygame.domain.models import (
    AppSetting,
    NotifyChannel,
    Portfolio,
    PortfolioReport,
)
from src.crazygame.services.ai import resolve_runtime_ai_client
from src.crazygame.services.instruments import upsert_instrument
from src.crazygame.services.portfolio_report import (
    PortfolioReportService,
    ReportInProgressError,
    report_dict,
)
from src.crazygame.services.portfolio_service import PortfolioError, PortfolioService
from src.crazygame.services.report_delivery import dispatch_report

router = APIRouter()


class PortfolioCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    scope: str | None = None
    capital: float | None = None
    instrument_ids: list[int] = []


class PortfolioUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    capital: float | None = None
    report_subscribed: bool | None = None


class TradeInstrument(BaseModel):
    symbol: str
    name: str = ""
    market: str
    asset_type: str = "stock"


class TradePayload(BaseModel):
    instrument_id: int | None = None
    instrument: TradeInstrument | None = None
    side: Literal["buy", "sell"]
    trade_date: str
    input_mode: Literal["amount", "shares"] = "amount"
    amount: float | None = None
    quantity: float | None = None
    price: float | None = None
    close_position: bool = False
    note: str = ""


class PortfolioOrder(BaseModel):
    item_ids: list[int] = []


class SubscriptionUpdate(BaseModel):
    push_enabled: bool = False
    channel_ids: list[int] = []
    frequency_days: int = 1


SUPPORTED_FREQUENCY_DAYS = {1, 2, 7, 30}


def _service(request: Request) -> PortfolioService:
    config = request.app.state.config
    return PortfolioService(
        session_factory=request.app.state.session_factory,
        quote_service=request.app.state.quote_service,
        report_time=(
            f"{config.portfolio_report_hour:02d}:{config.portfolio_report_minute:02d}"
        ),
    )


def _portfolio(db, portfolio_id: int) -> Portfolio:
    portfolio = db.get(Portfolio, portfolio_id)
    if portfolio is None:
        raise HTTPException(404, "portfolio not found")
    return portfolio


def _fail(error: PortfolioError) -> HTTPException:
    code = str(error)
    status = 404 if code in {"instrument_not_found", "trade_not_found"} else 422
    return HTTPException(status, detail={"code": code})


@router.get("")
def list_portfolios(request: Request, db=Depends(get_session)):
    rows = db.scalars(
        select(Portfolio).order_by(Portfolio.sort_order.desc(), Portfolio.id.desc())
    ).all()
    service = _service(request)
    return {"items": [service.summary(db, row) for row in rows]}


@router.put("/order")
def reorder_portfolios(
    payload: PortfolioOrder, request: Request, db=Depends(get_session)
):
    rows = list(db.scalars(select(Portfolio)).all())
    by_id = {row.id: row for row in rows}
    if len(set(payload.item_ids)) != len(payload.item_ids):
        raise HTTPException(422, detail={"code": "duplicate_portfolio"})
    missing = [item_id for item_id in payload.item_ids if item_id not in by_id]
    if missing:
        raise HTTPException(404, "portfolio not found")
    ordered = [by_id[item_id] for item_id in payload.item_ids]
    ordered.extend(row for row in rows if row.id not in set(payload.item_ids))
    total = len(ordered)
    for index, row in enumerate(ordered):
        row.sort_order = total - index
    db.commit()
    service = _service(request)
    return {"items": [service.summary(db, row) for row in ordered]}


@router.post("", status_code=201)
def create_portfolio(
    payload: PortfolioCreate, request: Request, db=Depends(get_session)
):
    service = _service(request)
    try:
        portfolio = service.create(
            db,
            name=payload.name,
            description=payload.description,
            instrument_ids=payload.instrument_ids,
            capital=payload.capital,
            scope=payload.scope,
        )
    except PortfolioError as error:
        raise _fail(error) from error
    return service.detail(db, portfolio)


@router.get("/{portfolio_id}")
def get_portfolio(portfolio_id: int, request: Request, db=Depends(get_session)):
    return _service(request).detail(db, _portfolio(db, portfolio_id))


@router.put("/{portfolio_id}/subscription")
def update_subscription(
    portfolio_id: int,
    payload: SubscriptionUpdate,
    request: Request,
    db=Depends(get_session),
):
    portfolio = _portfolio(db, portfolio_id)
    if not portfolio.report_subscribed:
        raise HTTPException(422, detail={"code": "not_subscribed"})
    if payload.frequency_days not in SUPPORTED_FREQUENCY_DAYS:
        raise HTTPException(422, detail={"code": "unsupported_frequency"})

    channel_ids = sorted({int(item) for item in payload.channel_ids})
    if channel_ids:
        channels = db.scalars(
            select(NotifyChannel).where(NotifyChannel.id.in_(channel_ids))
        ).all()
        if len(channels) != len(channel_ids):
            raise HTTPException(422, detail={"code": "channel_unavailable"})
        if payload.push_enabled and any(not channel.enabled for channel in channels):
            raise HTTPException(422, detail={"code": "channel_unavailable"})
    if payload.push_enabled and not channel_ids:
        raise HTTPException(422, detail={"code": "push_channel_required"})

    portfolio.report_push_enabled = payload.push_enabled
    portfolio.report_push_channel_ids = json.dumps(channel_ids)
    portfolio.report_push_frequency_days = payload.frequency_days
    db.commit()
    db.refresh(portfolio)
    return _service(request).summary(db, portfolio)


@router.put("/{portfolio_id}")
def update_portfolio(
    portfolio_id: int,
    payload: PortfolioUpdate,
    request: Request,
    db=Depends(get_session),
):
    portfolio = _portfolio(db, portfolio_id)
    if payload.name is not None:
        portfolio.name = payload.name
    if payload.description is not None:
        portfolio.description = payload.description
    if payload.capital is not None:
        portfolio.capital = payload.capital
    if payload.report_subscribed is not None:
        portfolio.report_subscribed = payload.report_subscribed
    db.commit()
    db.refresh(portfolio)
    return _service(request).detail(db, portfolio)


@router.delete("/{portfolio_id}")
def delete_portfolio(portfolio_id: int, db=Depends(get_session)):
    portfolio = _portfolio(db, portfolio_id)
    db.delete(portfolio)
    db.commit()
    return {"ok": True}


@router.get("/{portfolio_id}/series")
def portfolio_series(
    portfolio_id: int,
    request: Request,
    days: int = Query(default=365, ge=7, le=3650),
    db=Depends(get_session),
):
    portfolio = _portfolio(db, portfolio_id)
    service = _service(request)
    return {
        "portfolio_id": portfolio.id,
        "points": service.series(db, portfolio, days),
    }


@router.get("/{portfolio_id}/report/latest")
def latest_report(portfolio_id: int, db=Depends(get_session)):
    _portfolio(db, portfolio_id)
    row = db.scalars(
        select(PortfolioReport)
        .where(
            PortfolioReport.portfolio_id == portfolio_id,
            PortfolioReport.status == "success",
        )
        .order_by(PortfolioReport.trade_date.desc(), PortfolioReport.id.desc())
        .limit(1)
    ).first()
    if row is None:
        return Response(status_code=204)
    return report_dict(row)


@router.get("/{portfolio_id}/report/{trade_date}")
def report_by_date(portfolio_id: int, trade_date: str, db=Depends(get_session)):
    _portfolio(db, portfolio_id)
    row = db.scalar(
        select(PortfolioReport).where(
            PortfolioReport.portfolio_id == portfolio_id,
            PortfolioReport.trade_date == trade_date,
        )
    )
    if row is None or row.status != "success":
        raise HTTPException(404, "report not found")
    return report_dict(row)


class ReportRunPayload(BaseModel):
    force: bool = True
    trade_date: str | None = None
    notify: bool = False


@router.post("/{portfolio_id}/report/run")
def run_report(
    portfolio_id: int,
    request: Request,
    payload: ReportRunPayload | None = None,
    db=Depends(get_session),
):
    """立即生成当日日报；当 notify=True 且已订阅时，覆盖当天站内信并按订阅渠道推送。"""
    _portfolio(db, portfolio_id)
    config = request.app.state.config
    today = datetime.now(ZoneInfo(config.app_timezone)).date()
    target_date = today
    if payload is not None and payload.trade_date:
        try:
            target_date = date.fromisoformat(payload.trade_date)
        except ValueError as error:
            raise HTTPException(422, detail={"code": "invalid_trade_date"}) from error
    language_row = db.get(AppSetting, "language")
    language = language_row.value if language_row is not None and language_row.value else "zh-CN"

    ai = resolve_runtime_ai_client(
        session_factory=request.app.state.session_factory,
        secret_box=request.app.state.secret_box,
        fallback_base_url=config.ai_base_url,
        fallback_api_key=config.ai_api_key,
        fallback_model=config.ai_model,
        fallback_vision_model=config.ai_vision_model,
        runtime_client=request.app.state.ai,
    )
    service = PortfolioReportService(
        session_factory=request.app.state.session_factory,
        portfolio_service=_service(request),
        ai_client=ai,
    )
    try:
        result = service.generate_one(
            portfolio_id,
            target_date,
            language=language,
            force=True if payload is None else payload.force,
        )
    except ReportInProgressError as error:
        raise HTTPException(409, detail={"code": "report_in_progress"}) from error
    except Exception as error:
        raise HTTPException(502, detail={"code": str(error) or "report_failed"}) from error
    if result.get("status") != "success":
        raise HTTPException(502, detail={"code": result.get("error") or "report_failed"})
    if payload is not None and payload.notify:
        dispatch_report(
            session_factory=request.app.state.session_factory,
            secret_box=request.app.state.secret_box,
            sender=request.app.state.notification_sender,
            report_id=result["id"],
            portfolio_id=portfolio_id,
            trade_date=result["trade_date"],
            content_markdown=result["content_markdown"],
            payload=result.get("payload") or {},
            force_notify=True,
        )
    return result


@router.get("/{portfolio_id}/trades")
def list_trades(portfolio_id: int, request: Request, db=Depends(get_session)):
    portfolio = _portfolio(db, portfolio_id)
    service = _service(request)
    rows = sorted(
        service.trade_rows(db, portfolio.id),
        key=lambda row: (row.trade_date, row.id),
        reverse=True,
    )
    return {"items": [service.trade_dict(row) for row in rows]}


@router.post("/{portfolio_id}/trades", status_code=201)
def add_trade(
    portfolio_id: int,
    payload: TradePayload,
    request: Request,
    db=Depends(get_session),
):
    portfolio = _portfolio(db, portfolio_id)
    instrument_id = payload.instrument_id
    if instrument_id is None and payload.instrument is not None:
        instrument = upsert_instrument(
            db,
            symbol=payload.instrument.symbol,
            name=payload.instrument.name or payload.instrument.symbol,
            market=payload.instrument.market,
            asset_type=payload.instrument.asset_type,
        )
        instrument_id = instrument.id
    if instrument_id is None:
        raise HTTPException(422, detail={"code": "instrument_required"})
    try:
        return _service(request).add_trade(
            db,
            portfolio,
            instrument_id=instrument_id,
            side=payload.side,
            trade_date=payload.trade_date,
            input_mode=payload.input_mode,
            amount=payload.amount,
            quantity=payload.quantity,
            note=payload.note,
            price_override=payload.price,
            close_position=payload.close_position,
        )
    except PortfolioError as error:
        raise _fail(error) from error


@router.post("/{portfolio_id}/trades/{trade_id}/rollback")
def rollback_trade(
    portfolio_id: int,
    trade_id: int,
    request: Request,
    db=Depends(get_session),
):
    portfolio = _portfolio(db, portfolio_id)
    try:
        return _service(request).rollback_trade(db, portfolio, trade_id)
    except PortfolioError as error:
        raise _fail(error) from error


@router.delete("/{portfolio_id}/trades/{trade_id}")
def delete_trade(
    portfolio_id: int,
    trade_id: int,
    request: Request,
    db=Depends(get_session),
):
    portfolio = _portfolio(db, portfolio_id)
    try:
        _service(request).delete_trade(db, portfolio, trade_id)
    except PortfolioError as error:
        raise _fail(error) from error
    return {"ok": True}
