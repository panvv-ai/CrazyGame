from __future__ import annotations

from pathlib import Path

from support import make_client


def test_disclaimer_flag_roundtrip(tmp_path: Path):
    client = make_client(tmp_path)
    assert client.get("/api/settings").json()["disclaimer_dismissed"] is False

    payload = {**client.get("/api/settings").json(), "disclaimer_dismissed": True}
    updated = client.put("/api/settings", json=payload).json()
    assert updated["disclaimer_dismissed"] is True

    assert client.get("/api/settings").json()["disclaimer_dismissed"] is True


def test_version_endpoint_has_build_date(tmp_path: Path):
    client = make_client(tmp_path)
    body = client.get("/api/version").json()
    assert body["version"]
    assert body["build_date"]


def test_ai_key_never_returned_plaintext(tmp_path: Path):
    client = make_client(tmp_path)
    client.put(
        "/api/settings",
        json={
            "language": "zh-CN",
            "ai": {
                "base_url": "https://api.example.com/v1",
                "api_key": "sk-secret-value",
                "model": "gpt-4o-mini",
                "vision_model": "",
            },
        },
    )

    body = client.get("/api/settings").json()
    assert "sk-secret-value" not in str(body)
    assert body["ai"]["api_key"]
