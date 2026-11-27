from __future__ import annotations

from src.crazygame.services.catalog import classify_search_item


def test_hk_warrant_excluded():
    item = {
        "Name": "腾讯法兴七三购A",
        "Classify": "HKStock",
        "SecurityTypeName": "港股",
        "Code": "13005",
    }
    assert classify_search_item(item) is None


def test_hk_cbbc_excluded():
    item = {
        "Name": "恒指摩通九四熊A",
        "Classify": "HKStock",
        "SecurityTypeName": "港股",
        "Code": "50001",
    }
    assert classify_search_item(item) is None


def test_hk_stock_kept():
    item = {
        "Name": "腾讯控股",
        "Classify": "HKStock",
        "SecurityTypeName": "港股",
        "Code": "700",
    }
    result = classify_search_item(item)
    assert result is not None
    assert result.market == "HK"
    assert result.symbol == "00700"


def test_cn_etf_kept():
    item = {
        "Name": "沪深300ETF",
        "Classify": "ETF",
        "SecurityTypeName": "ETF",
        "Code": "510300",
    }
    result = classify_search_item(item)
    assert result is not None
    assert result.asset_type == "listed_etf"
