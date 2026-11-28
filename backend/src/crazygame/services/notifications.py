from __future__ import annotations

import re
from datetime import datetime

# lark_md 只支持行内语法，标题、表格、引用、代码块都要先拆成卡片元素。
_HEADING_RE = re.compile(r"^#{1,6}\s+(.*)$")
_BULLET_RE = re.compile(r"^\s*[-*+]\s+(.*)$")
_ORDERED_RE = re.compile(r"^\s*(\d+)[.)]\s+(.*)$")
_QUOTE_RE = re.compile(r"^\s*>\s?(.*)$")
_TABLE_ROW_RE = re.compile(r"^\s*\|(.+)\|\s*$")
_TABLE_RULE_RE = re.compile(r"^\s*\|[\s:\-|]+\|\s*$")
_RULE_RE = re.compile(r"^\s*([-*_])(\s*\1){2,}\s*$")
_FENCE_RE = re.compile(r"^\s*```")
_MAX_BLOCKS = 40
_MAX_CHARS = 4000


def _display_timestamp(value: str) -> str:
    """把 ISO 行情时间转换为通知中易读的日期时间，保留原始时区墙钟。"""
    if not value:
        return ""
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).strftime(
            "%Y-%m-%d %H:%M:%S"
        )
    except ValueError:
        return value.replace("T", " ", 1).split("+", 1)[0][:19]


def render_alert_message(rule_name: str, quote: dict, language: str) -> dict[str, str]:
    """根据界面语言生成提醒标题与 Markdown 正文，并保留行情时间与新鲜度。"""
    english = language.startswith("en")
    name = quote.get("name") or quote.get("symbol") or ""
    symbol = quote.get("symbol") or ""
    price = quote.get("current_price")
    change = quote.get("change_pct")
    as_of = _display_timestamp(str(quote.get("as_of") or ""))
    freshness = quote.get("freshness") or ""
    rule = (rule_name or "").strip()
    price_text = f"{price:.2f}" if price is not None else "--"
    change_text = f"{change:+.2f}%" if change is not None else "--"

    if english:
        title = f"Condition alert · {name} ({symbol})"
        summary = f"{name} · {price_text} ({change_text})"
        lines = []
        if rule:
            lines.append(f"**Rule**: {rule}")
        lines.extend(
            [
                f"- Current price: {price_text}",
                f"- Change: {change_text}",
                f"- Data: {freshness} · {as_of}",
            ]
        )
    else:
        title = f"标的条件提醒 · {name} ({symbol})"
        summary = f"{name} · {price_text}（{change_text}）"
        lines = []
        if rule:
            lines.append(f"**规则**：{rule}")
        lines.extend(
            [
                f"- 现价：{price_text}",
                f"- 涨跌幅：{change_text}",
                f"- 数据：{freshness} · {as_of}",
            ]
        )
    return {"title": title, "summary": summary, "body": "\n".join(lines)}


def _inline(text: str) -> str:
    """去掉 lark_md 不认识的代码标记，保留加粗、斜体与链接。"""
    return text.replace("`", "").strip()


def _table_line(row: str) -> str:
    cells = [cell.strip() for cell in row.strip().strip("|").split("|")]
    return " · ".join(cell for cell in cells if cell)


def markdown_to_card_elements(markdown: str) -> list[dict]:
    """把 Markdown 转成飞书卡片元素：标题转加粗、表格转逐行文本。

    lark_md 只解析行内语法，直接塞整篇 Markdown 会把 `##`、`|`、反引号原样打出来。
    """
    blocks: list[dict] = []
    buffer: list[str] = []
    kind = ""
    in_code = False

    def flush() -> None:
        nonlocal buffer, kind
        if buffer:
            content = "\n".join(buffer).strip()
            if content:
                blocks.append(
                    {"tag": "div", "text": {"tag": "lark_md", "content": content}}
                )
        buffer = []
        kind = ""

    for raw in markdown.splitlines():
        stripped = raw.strip()
        if _FENCE_RE.match(stripped):
            flush()
            in_code = not in_code
            continue
        if in_code:
            if kind != "code":
                flush()
                kind = "code"
            buffer.append(_inline(raw))
            continue
        if not stripped:
            flush()
            continue
        if _RULE_RE.match(stripped):
            flush()
            blocks.append({"tag": "hr"})
            continue
        heading = _HEADING_RE.match(stripped)
        if heading:
            flush()
            blocks.append(
                {
                    "tag": "div",
                    "text": {
                        "tag": "lark_md",
                        "content": f"**{_inline(heading.group(1))}**",
                    },
                }
            )
            continue
        if _TABLE_ROW_RE.match(stripped):
            if _TABLE_RULE_RE.match(stripped):
                continue
            if kind != "table":
                flush()
                kind = "table"
            buffer.append(_table_line(stripped))
            continue
        quote = _QUOTE_RE.match(stripped)
        if quote:
            if kind != "quote":
                flush()
                kind = "quote"
            buffer.append(_inline(quote.group(1)))
            continue
        bullet = _BULLET_RE.match(stripped)
        if bullet:
            if kind != "list":
                flush()
                kind = "list"
            buffer.append(f"• {_inline(bullet.group(1))}")
            continue
        ordered = _ORDERED_RE.match(stripped)
        if ordered:
            if kind != "list":
                flush()
                kind = "list"
            buffer.append(f"{ordered.group(1)}. {_inline(ordered.group(2))}")
            continue
        if kind != "para":
            flush()
            kind = "para"
        buffer.append(_inline(stripped))
    flush()

    kept: list[dict] = []
    used = 0
    truncated = False
    for block in blocks:
        if block["tag"] == "hr":
            if len(kept) < _MAX_BLOCKS:
                kept.append(block)
            continue
        content = block["text"]["content"]
        if len(kept) >= _MAX_BLOCKS or used + len(content) > _MAX_CHARS:
            truncated = True
            break
        kept.append(block)
        used += len(content)
    if truncated:
        kept.append(
            {
                "tag": "div",
                "text": {"tag": "lark_md", "content": "…完整内容请在应用内查看"},
            }
        )
    if not kept:
        kept.append({"tag": "div", "text": {"tag": "lark_md", "content": ""}})
    return kept


def build_feishu_payload(title: str, body: str, url: str = "") -> dict:
    """构造飞书交互卡片；正文按卡片元素渲染，有应用地址时附带可点击按钮。"""
    elements = markdown_to_card_elements(body)
    if url:
        elements.append(
            {
                "tag": "action",
                "actions": [
                    {
                        "tag": "button",
                        "text": {"tag": "plain_text", "content": "打开 CrazyGame"},
                        "url": url,
                        "type": "primary",
                    }
                ],
            }
        )
    return {
        "msg_type": "interactive",
        "card": {
            "config": {"wide_screen_mode": True},
            "header": {
                "template": "blue",
                "title": {"tag": "plain_text", "content": title},
            },
            "elements": elements,
        },
    }


def build_aliyun_template_params(context: dict) -> dict[str, str]:
    """把内部提醒上下文映射为阿里云短信模板变量。"""
    price = context.get("current_price")
    change = context.get("change_pct")
    return {
        "rule": str(context.get("rule") or "价格提醒"),
        "name": str(context.get("name") or context.get("symbol") or ""),
        "price": f"{float(price):.2f}" if price is not None else "--",
        "change": f"{float(change):+.2f}%" if change is not None else "--",
    }

