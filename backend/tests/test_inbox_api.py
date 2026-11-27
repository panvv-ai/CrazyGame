from __future__ import annotations

from pathlib import Path

from src.crazygame.domain.models import InboxMessage, utc_now
from support import make_client


def seed_messages(client, total: int = 3, read: int = 1) -> list[int]:
    with client.app.state.session_factory() as db:
        rows = []
        for index in range(total):
            row = InboxMessage(
                kind="report",
                title=f"消息 {index}",
                summary="",
                body="",
                ref_kind="portfolio",
                ref_id=index,
            )
            db.add(row)
            rows.append(row)
        db.commit()
        for row in rows[:read]:
            row.read_at = utc_now()
        db.commit()
        return [row.id for row in rows]


def test_list_unread_only(tmp_path: Path):
    client = make_client(tmp_path)
    seed_messages(client, total=3, read=1)

    body = client.get("/api/inbox?unread=1").json()
    assert body["unread_count"] == 2
    assert len(body["items"]) == 2
    assert all(item["read_at"] is None for item in body["items"])

    everything = client.get("/api/inbox").json()
    assert len(everything["items"]) == 3


def test_mark_read_decrements_count(tmp_path: Path):
    client = make_client(tmp_path)
    ids = seed_messages(client, total=3, read=0)

    assert client.post(f"/api/inbox/{ids[0]}/read").json()["ok"] is True
    body = client.get("/api/inbox").json()
    assert body["unread_count"] == 2


def test_read_all_clears_count(tmp_path: Path):
    client = make_client(tmp_path)
    seed_messages(client, total=3, read=0)

    response = client.post("/api/inbox/read-all")
    assert response.status_code == 200
    assert response.json()["updated"] == 3
    assert client.get("/api/inbox").json()["unread_count"] == 0
