from __future__ import annotations

from pathlib import Path

from support import make_client


def test_reorder_moves_only_the_submitted_group(tmp_path: Path):
    client = make_client(tmp_path)
    ids = []
    for symbol, name, market in [
        ("600519", "贵州茅台", "CN"),
        ("AAPL", "苹果", "US"),
        ("600036", "招商银行", "CN"),
    ]:
        response = client.post(
            "/api/watchlist",
            json={
                "symbol": symbol,
                "name": name,
                "market": market,
                "asset_type": "stock",
            },
        )
        assert response.status_code == 201, response.text
        ids.append(response.json()["id"])

    symbols = [
        item["symbol"] for item in client.get("/api/watchlist").json()["items"]
    ]
    assert symbols == ["600036", "AAPL", "600519"]

    response = client.put(
        "/api/watchlist/order",
        json={"kind": "stock", "item_ids": [ids[0], ids[2]]},
    )
    assert response.status_code == 200, response.text

    symbols = [
        item["symbol"] for item in client.get("/api/watchlist").json()["items"]
    ]
    assert symbols == ["600519", "AAPL", "600036"]


def test_watchlist_payload_keeps_the_watchlist_row_id(tmp_path: Path):
    client = make_client(tmp_path)

    def add(symbol: str, name: str, market: str) -> dict:
        return client.post(
            "/api/watchlist",
            json={
                "symbol": symbol,
                "name": name,
                "market": market,
                "asset_type": "stock",
            },
        ).json()

    first = add("600519", "贵州茅台", "CN")
    add("AAPL", "苹果", "US")
    assert client.delete(f"/api/watchlist/{first['id']}").status_code == 200

    again = add("600519", "贵州茅台", "CN")
    assert again["id"] != again["instrument_id"]

    items = client.get("/api/watchlist").json()["items"]
    target = next(item for item in items if item["symbol"] == "600519")
    assert target["id"] == again["id"]
    assert client.delete(f"/api/watchlist/{target['id']}").status_code == 200


def test_reorder_all_covers_a_mixed_list(tmp_path: Path):
    client = make_client(tmp_path)
    ids = []
    for symbol, name, market, asset_type in [
        ("600519", "贵州茅台", "CN", "stock"),
        ("AAPL", "苹果", "US", "stock"),
        ("510300", "沪深300ETF", "CN", "listed_etf"),
    ]:
        response = client.post(
            "/api/watchlist",
            json={
                "symbol": symbol,
                "name": name,
                "market": market,
                "asset_type": asset_type,
            },
        )
        ids.append(response.json()["id"])

    order = [ids[0], ids[2], ids[1]]
    response = client.put(
        "/api/watchlist/order", json={"kind": "all", "item_ids": order}
    )
    assert response.status_code == 200, response.text

    symbols = [
        item["symbol"] for item in client.get("/api/watchlist").json()["items"]
    ]
    assert symbols == ["600519", "510300", "AAPL"]
