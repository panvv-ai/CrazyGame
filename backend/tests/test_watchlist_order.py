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
