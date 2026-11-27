from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select

from src.crazygame.api.dependencies import get_session
from src.crazygame.domain.models import InboxMessage, utc_now

router = APIRouter()


def _message_dict(row: InboxMessage) -> dict:
    return {
        "id": row.id,
        "kind": row.kind,
        "title": row.title,
        "summary": row.summary,
        "body": row.body,
        "ref_kind": row.ref_kind,
        "ref_id": row.ref_id,
        "read_at": row.read_at.isoformat(timespec="seconds") if row.read_at else None,
        "created_at": row.created_at.isoformat(timespec="seconds"),
    }


@router.get("")
def list_inbox(
    unread: int = Query(default=0),
    limit: int = Query(default=50, ge=1, le=200),
    db=Depends(get_session),
):
    query = select(InboxMessage)
    if unread:
        query = query.where(InboxMessage.read_at.is_(None))
    query = query.order_by(
        InboxMessage.created_at.desc(), InboxMessage.id.desc()
    ).limit(limit)
    items = db.scalars(query).all()
    unread_count = db.scalar(
        select(func.count())
        .select_from(InboxMessage)
        .where(InboxMessage.read_at.is_(None))
    )
    return {
        "items": [_message_dict(row) for row in items],
        "unread_count": int(unread_count or 0),
    }


@router.post("/read-all")
def mark_all_read(db=Depends(get_session)):
    rows = db.scalars(
        select(InboxMessage).where(InboxMessage.read_at.is_(None))
    ).all()
    moment = utc_now()
    for row in rows:
        row.read_at = moment
    db.commit()
    return {"ok": True, "updated": len(rows)}


@router.post("/{message_id}/read")
def mark_read(message_id: int, db=Depends(get_session)):
    row = db.get(InboxMessage, message_id)
    if row is None:
        raise HTTPException(404, "message not found")
    if row.read_at is None:
        row.read_at = utc_now()
        db.commit()
    return {"ok": True}
