from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from src.crazygame.domain.instruments import canonical_instrument_fields
from src.crazygame.domain.models import Instrument


def upsert_instrument(
    db: Session,
    *,
    symbol: str,
    name: str,
    market: str,
    asset_type: str,
) -> Instrument:
    """按 symbol、market、asset_type 获取或创建标准化标的。"""
    market_code, asset, currency, quote_mode = canonical_instrument_fields(
        symbol, market, asset_type
    )
    instrument = db.scalar(
        select(Instrument).where(
            Instrument.symbol == symbol,
            Instrument.market == market_code,
            Instrument.asset_type == asset,
        )
    )
    if instrument:
        instrument.name = name
        return instrument
    instrument = Instrument(
        symbol=symbol,
        name=name,
        market=market_code,
        asset_type=asset,
        currency=currency,
        quote_mode=quote_mode,
    )
    db.add(instrument)
    db.flush()
    return instrument
