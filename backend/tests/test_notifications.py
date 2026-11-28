from __future__ import annotations

from src.crazygame.services.notifications import (
    build_feishu_payload,
    markdown_to_card_elements,
    render_alert_message,
)

SAMPLE = """## 持仓复盘

### 表现
- 总资产：¥144,877.94
- 当日盈亏：+¥2,188.41，单日 **+12.85%**

| 标的 | 权重 | 当日涨跌 |
|---|---:|---:|
| 人工智能ETF华夏 | 68.97% | +10.04% |

> 数据基于当日收盘价，非官方净值。

1. 第一点
2. 第二点
"""


def contents(elements: list[dict]) -> list[str]:
    return [item["text"]["content"] for item in elements if item["tag"] == "div"]


def test_alert_message_formats_iso_timestamp_for_people():
    message = render_alert_message(
        "特斯拉股价",
        {
            "name": "特斯拉",
            "symbol": "TSLA",
            "current_price": 379.78,
            "change_pct": 0.46,
            "as_of": "2026-11-11T16:35:04-05:00",
            "freshness": "live",
        },
        "zh-CN",
    )

    assert "数据：live · 2026-11-11 16:35:04" in message["body"]
    assert "T16:35:04-05:00" not in message["body"]


def test_markdown_becomes_card_blocks() -> None:
    elements = markdown_to_card_elements(SAMPLE)
    texts = contents(elements)

    assert "**持仓复盘**" in texts
    assert "**表现**" in texts
    assert any(line.startswith("• 总资产") for text in texts for line in text.splitlines())
    assert any(line.startswith("• 当日盈亏") for text in texts for line in text.splitlines())

    joined = "\n".join(texts)
    assert "##" not in joined
    assert "|" not in joined
    assert "|---|---:|" not in joined
    assert "人工智能ETF华夏 · 68.97% · +10.04%" in joined
    assert "标的 · 权重 · 当日涨跌" in joined
    assert "> 数据" not in joined
    assert "数据基于当日收盘价，非官方净值。" in joined
    assert "1. 第一点" in joined
    assert "2. 第二点" in joined


def test_inline_code_markers_are_dropped() -> None:
    elements = markdown_to_card_elements("数据口径：`official_nav`")
    assert "数据口径：official_nav" in contents(elements)


def test_headings_keep_bold_but_not_hashes() -> None:
    elements = markdown_to_card_elements("### 具体观察")
    assert contents(elements) == ["**具体观察**"]


def test_long_reports_are_truncated_with_a_notice() -> None:
    elements = markdown_to_card_elements("段落\n\n" * 400)
    joined = "\n".join(contents(elements))
    assert "完整内容请在应用内查看" in joined
    assert len(elements) <= 41


def test_feishu_payload_stays_an_interactive_card() -> None:
    payload = build_feishu_payload(
        "我的持仓 · 2026-11-28 日报", SAMPLE, "http://127.0.0.1:8000/portfolios?id=1"
    )
    assert payload["msg_type"] == "interactive"
    card = payload["card"]
    assert card["header"]["title"]["content"] == "我的持仓 · 2026-11-28 日报"
    assert card["elements"][-1]["tag"] == "action"
    assert card["elements"][-1]["actions"][0]["url"].endswith("/portfolios?id=1")
    assert all(
        element["text"]["tag"] != "plain_text"
        for element in card["elements"]
        if element["tag"] == "div"
    )
