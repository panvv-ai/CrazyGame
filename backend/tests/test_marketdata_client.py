from __future__ import annotations

from marketdata.client import MarketData


class _StubEngine:
    def __init__(self) -> None:
        self.cache_ttl: float | None = None

    def fetch(self, request, *, min_count, cache_ttl_sec):
        self.cache_ttl = cache_ttl_sec
        return type("Response", (), {"ok": True, "data": ["bar"]})()


def test_klines_uses_a_cache():
    client = object.__new__(MarketData)
    engine = _StubEngine()
    client._kline_engine = engine

    assert client.klines("600519", market="CN", days=30) == ["bar"]
    assert engine.cache_ttl and engine.cache_ttl > 0
