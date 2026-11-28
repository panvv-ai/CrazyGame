from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from src.crazygame import __build_date__, __version__
from src.crazygame.api.dependencies import get_session
from src.crazygame.api.serializers import normalize_member_points, watchlist_dict
from src.crazygame.domain.models import Instrument, WatchlistItem
from src.crazygame.domain.schemas import WatchlistCreate, WatchlistOrder
from src.crazygame.services.catalog import (
    InstrumentSearchUnavailable,
    search_instruments,
)
from src.crazygame.services.instruments import upsert_instrument
from src.crazygame.services.ai import resolve_runtime_ai_client
from src.crazygame.services.ai_image import (
    MAX_IMAGE_BYTES,
    ImageRecognitionService,
    ImageValidationError,
)

router = APIRouter()
public_router = APIRouter()


def _upsert_instrument(db: Session, payload: WatchlistCreate) -> Instrument:
    """按 symbol、market、asset_type 获取或创建标准化标的。"""
    return upsert_instrument(
        db,
        symbol=payload.symbol,
        name=payload.name,
        market=payload.market,
        asset_type=payload.asset_type,
    )


@public_router.get("/health")
def health():
    """返回容器健康检查所需的轻量状态响应。"""
    return {"status": "ok", "database": "ok"}


@public_router.get("/version")
def version():
    """返回后端当前版本号与构建日期。"""
    return {"version": __version__, "build_date": __build_date__}


@router.get("/instruments/search")
def instrument_search(
    q: str = Query(min_length=1),
    market: str = Query(default=""),
    asset_type: str = Query(default=""),
):
    """搜索并过滤可加入自选的股票、ETF 或场外基金。"""
    try:
        items = search_instruments(q, market=market, asset_type=asset_type)
    except InstrumentSearchUnavailable as error:
        raise HTTPException(503, "instrument search unavailable") from error
    return {
        "items": [
            {
                "symbol": item.symbol,
                "name": item.name,
                "market": item.market,
                "asset_type": item.asset_type,
                "currency": item.currency,
                "quote_mode": item.quote_mode,
            }
            for item in items
        ]
    }


@router.post("/instruments/recognize-image")
def recognize_instruments_image(
    request: Request,
    file: UploadFile = File(...),
):
    """Extract stock/ETF candidates from an image without persisting them."""
    mime_type = (file.content_type or "").split(";")[0].strip().lower()
    data = file.file.read(MAX_IMAGE_BYTES + 1)
    config = request.app.state.config
    ai = resolve_runtime_ai_client(
        session_factory=request.app.state.session_factory,
        secret_box=request.app.state.secret_box,
        fallback_base_url=config.ai_base_url,
        fallback_api_key=config.ai_api_key,
        fallback_model=config.ai_model,
        fallback_vision_model=config.ai_vision_model,
        runtime_client=request.app.state.ai,
    )
    if ai is None:
        raise HTTPException(503, "AI service is not configured")
    try:
        items = ImageRecognitionService(
            ai_client=ai,
            search=search_instruments,
        ).recognize(data, mime_type)
    except ImageValidationError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(502, f"image recognition failed: {str(exc)[:160]}") from exc
    return {"items": items}


@router.get("/instruments/{instrument_id}/series")
def instrument_series(
    instrument_id: int,
    request: Request,
    days: int = Query(default=365, ge=7, le=3650),
    db: Session = Depends(get_session),
):
    """返回单个标的的归一历史曲线，供自选项图表使用。"""
    instrument = db.get(Instrument, instrument_id)
    if instrument is None:
        raise HTTPException(404, "instrument not found")
    points = request.app.state.quote_service.fetch_daily_points(
        instrument,
        days=days,
    )
    return {
        "instrument_id": instrument.id,
        "symbol": instrument.symbol,
        "name": instrument.name,
        "points": normalize_member_points(points),
    }


@router.get("/watchlist")
def list_watchlist(
    kind: str = Query(default=""),
    db: Session = Depends(get_session),
):
    """按股票/基金类型返回自选清单。"""
    query = select(WatchlistItem).order_by(
        WatchlistItem.sort_order.asc(), WatchlistItem.id.asc()
    )
    if kind:
        query = query.where(WatchlistItem.kind == kind)
    items = db.scalars(query).all()
    return {"items": [watchlist_dict(item) for item in items]}


@router.get("/quotes")
def watchlist_quotes(
    request: Request,
    kind: str = Query(default=""),
    db: Session = Depends(get_session),
):
    """返回自选清单及其最新行情快照。"""
    query = select(WatchlistItem).order_by(
        WatchlistItem.sort_order.asc(), WatchlistItem.id.asc()
    )
    if kind:
        query = query.where(WatchlistItem.kind == kind)
    items = db.scalars(query).all()
    quotes = request.app.state.quote_service.fetch_quotes(
        [item.instrument for item in items]
    )
    return {
        "items": [
            {
                **watchlist_dict(item),
                "quote": (
                    quotes.get((item.instrument.symbol, item.instrument.market)).as_dict()
                    if quotes.get((item.instrument.symbol, item.instrument.market))
                    else None
                ),
            }
            for item in items
        ]
    }


@router.put("/watchlist/order")
def reorder_watchlist(payload: WatchlistOrder, db: Session = Depends(get_session)):
    """持久化自选卡片顺序，并保留未参与本次拖拽项目的相对位置。

    前端拖拽的是某个分组（例如仅 A 股）；实现会把这些卡片依次放回它们原本
    在全局顺序中占据的槽位，再统一重排，因此其它分组互不干扰。
    """
    rows = list(
        db.scalars(
            select(WatchlistItem).order_by(
                WatchlistItem.sort_order.asc(), WatchlistItem.id.asc()
            )
        ).all()
    )
    rows_by_id = {row.id: row for row in rows}
    missing = [item_id for item_id in payload.item_ids if item_id not in rows_by_id]
    if missing:
        raise HTTPException(
            404,
            f"{payload.kind} watchlist items not found: {missing}",
        )
    if len(set(payload.item_ids)) != len(payload.item_ids):
        raise HTTPException(422, "duplicate watchlist items")

    if payload.kind == "all":
        positions = list(range(len(rows)))
    else:
        positions = [index for index, row in enumerate(rows) if row.kind == payload.kind]
    kind_rows = [rows[index] for index in positions]
    target_ids = {row.id for row in kind_rows}
    if any(item_id not in target_ids for item_id in payload.item_ids):
        raise HTTPException(422, "watchlist items outside the reorder scope")
    slots = [index for index, row in enumerate(kind_rows) if row.id in payload.item_ids]
    for slot, item_id in zip(slots, payload.item_ids):
        kind_rows[slot] = rows_by_id[item_id]
    for position, row in zip(positions, kind_rows):
        rows[position] = row
    for sort_order, row in enumerate(rows):
        row.sort_order = sort_order
    db.commit()
    return {"items": [watchlist_dict(row) for row in rows]}


@router.post("/watchlist", status_code=201)
def add_watchlist(payload: WatchlistCreate, db: Session = Depends(get_session)):
    instrument = _upsert_instrument(db, payload)
    kind = "fund" if instrument.asset_type != "stock" else "stock"
    item = db.scalar(
        select(WatchlistItem).where(
            WatchlistItem.instrument_id == instrument.id,
            WatchlistItem.kind == kind,
        )
    )
    if item is None:
        orders = list(db.scalars(select(WatchlistItem.sort_order)).all())
        order = min(orders) - 1 if orders else 0
        item = WatchlistItem(
            instrument_id=instrument.id,
            kind=kind,
            sort_order=order,
        )
        db.add(item)
    db.commit()
    db.refresh(item)
    return watchlist_dict(item)


@router.delete("/watchlist/{item_id}")
def delete_watchlist(item_id: int, db: Session = Depends(get_session)):
    item = db.get(WatchlistItem, item_id)
    if item is None:
        raise HTTPException(404, "watchlist item not found")
    db.delete(item)
    db.commit()
    return {"ok": True}



