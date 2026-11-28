from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import select

from src.crazygame.api.dependencies import get_session
from src.crazygame.domain.models import Portfolio, PortfolioReport, WatchlistItem
from src.crazygame.services.portfolio_service import PortfolioService

router = APIRouter()


def _service(request: Request) -> PortfolioService:
    config = request.app.state.config
    return PortfolioService(
        session_factory=request.app.state.session_factory,
        quote_service=request.app.state.quote_service,
        report_time=(
            f"{config.portfolio_report_hour:02d}:{config.portfolio_report_minute:02d}"
        ),
    )


def _portfolios(db):
    return db.scalars(
        select(Portfolio).order_by(Portfolio.sort_order.asc(), Portfolio.id.asc())
    ).all()


def _summaries(request: Request, db, *, include_streak: bool = True) -> list[dict]:
    service = _service(request)
    return [
        service.summary(db, row, include_streak=include_streak)
        for row in _portfolios(db)
    ]


@router.get("/overview/aggregate")
def overview_aggregate(request: Request, db=Depends(get_session)):
    items = _summaries(request, db, include_streak=False)
    market_value = sum(item["market_value"] for item in items)
    day_change = sum(item["day_change"] for item in items)
    total_pnl = sum(item["total_pnl"] for item in items)
    invested = sum(item["invested"] for item in items)
    cash = sum(item["cash"] for item in items)
    total_value = market_value + cash
    base = market_value - day_change
    return {
        "total_value": round(total_value, 2),
        "market_value": round(market_value, 2),
        "day_pnl": round(day_change, 2),
        "day_pnl_pct": round(day_change / base * 100, 4) if base > 0 else None,
        "total_pnl": round(total_pnl, 2),
        "total_pnl_pct": round(total_pnl / invested * 100, 4) if invested > 0 else None,
        "invested": round(invested, 2),
        "cash": round(cash, 2),
        "position_ratio": round(market_value / total_value, 4)
        if total_value > 0
        else None,
        "currency": "CNY",
    }


@router.get("/overview/ranking")
def overview_ranking(
    request: Request,
    sort: str = Query(default="return"),
    db=Depends(get_session),
):
    try:
        items = _summaries(request, db)
    except Exception as error:
        raise HTTPException(500, detail={"code": "ranking_unavailable"}) from error

    key = "day_change_pct" if sort == "day" else "total_pnl_pct"
    ordered = sorted(
        items,
        key=lambda item: item[key] if item[key] is not None else float("-inf"),
        reverse=True,
    )
    return {
        "items": [
            {
                "id": item["id"],
                "name": item["name"],
                "scope": item["scope"],
                "total_pnl_pct": item["total_pnl_pct"],
                "day_change_pct": item["day_change_pct"],
                "streak": item["streak"],
                "created_at": item["created_at"],
            }
            for item in ordered
        ]
    }


@router.get("/overview/insight")
def overview_insight(db=Depends(get_session)):
    row = db.scalars(
        select(PortfolioReport)
        .join(Portfolio, Portfolio.id == PortfolioReport.portfolio_id)
        .where(
            Portfolio.report_subscribed.is_(True),
            PortfolioReport.status == "success",
        )
        .order_by(PortfolioReport.trade_date.desc(), PortfolioReport.id.desc())
        .limit(1)
    ).first()
    if row is None:
        return Response(status_code=204)
    return {
        "portfolio_id": row.portfolio_id,
        "portfolio_name": row.portfolio.name,
        "trade_date": row.trade_date,
        "generated_at": row.updated_at.isoformat(timespec="seconds"),
        "content_markdown": row.content_markdown,
        "model_label": row.model_label,
    }


@router.get("/watchlist/movers")
def watchlist_movers(
    request: Request,
    limit: int = Query(default=4, ge=1, le=20),
    db=Depends(get_session),
):
    items = db.scalars(
        select(WatchlistItem).order_by(
            WatchlistItem.sort_order.asc(), WatchlistItem.id.asc()
        )
    ).all()
    seen: set[int] = set()
    instruments = []
    for item in items:
        if item.instrument_id in seen:
            continue
        seen.add(item.instrument_id)
        instruments.append(item.instrument)
    quotes = request.app.state.quote_service.fetch_quotes(instruments)

    rows = []
    for instrument in instruments:
        snapshot = quotes.get((instrument.symbol, instrument.market))
        if snapshot is None or snapshot.change_pct is None:
            continue
        rows.append(
            {
                "instrument_id": instrument.id,
                "symbol": instrument.symbol,
                "name": instrument.name,
                "market": instrument.market,
                "asset_type": instrument.asset_type,
                "current_price": snapshot.current_price,
                "change_pct": snapshot.change_pct,
                "quote": snapshot.as_dict(),
            }
        )
    rows.sort(key=lambda row: abs(row["change_pct"]), reverse=True)
    return {"items": rows[:limit]}
