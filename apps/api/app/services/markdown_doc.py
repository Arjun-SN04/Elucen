"""Turn the Markdown the model writes into a page document (Tiptap JSON).

Covers what reports use: headings, paragraphs, bullet and numbered lists, quotes, code blocks,
rules, and bold, italic, inline code and links inside text. Anything else stays as plain text.
Only http(s) and in-app (`/…`) links become links.
"""

import re
from typing import Any

_HEADING = re.compile(r"^(#{1,6})\s+(.*)$")
_BULLET = re.compile(r"^\s*[-*+]\s+(.*)$")
_NUMBERED = re.compile(r"^\s*(\d{1,4})[.)]\s+(.*)$")
_QUOTE = re.compile(r"^\s*>\s?(.*)$")
_RULE = re.compile(r"^\s*(?:-{3,}|\*{3,}|_{3,})\s*$")
_FENCE = re.compile(r"^\s*```")
# Inline: code, links, bold, italic, in that order of precedence.
_INLINE = re.compile(
    r"`(?P<code>[^`\n]+)`"
    r"|\[(?P<label>[^\]\n]+)\]\((?P<href>[^)\s]+)\)"
    r"|\*\*(?P<bold>.+?)\*\*"
    r"|__(?P<bold2>.+?)__"
    r"|(?<![\w*])\*(?P<italic>[^*\n]+?)\*(?![\w*])"
    r"|(?<![\w_])_(?P<italic2>[^_\n]+?)_(?![\w_])"
)


def _safe_href(href: str) -> str | None:
    if re.match(r"^https?://", href, re.IGNORECASE) or (href.startswith("/") and not href.startswith("//")):
        return href
    return None


def _text(text: str, marks: list[dict[str, Any]]) -> dict[str, Any]:
    node: dict[str, Any] = {"type": "text", "text": text}
    if marks:
        node["marks"] = marks
    return node


def inline(text: str, marks: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    """Inline Markdown as text nodes with marks."""
    marks = marks or []
    nodes: list[dict[str, Any]] = []
    pos = 0
    for m in _INLINE.finditer(text):
        if m.start() > pos:
            nodes.append(_text(text[pos : m.start()], marks))
        if m["code"] is not None:
            nodes.append(_text(m["code"], [*marks, {"type": "code"}]))
        elif m["label"] is not None:
            href = _safe_href(m["href"])
            if href is None:
                nodes.extend(inline(m["label"], marks))
            else:
                link = {
                    "type": "link",
                    "attrs": {"href": href, "target": None if href.startswith("/") else "_blank"},
                }
                nodes.extend(inline(m["label"], [*marks, link]))
        elif (bold := m["bold"] or m["bold2"]) is not None:
            nodes.extend(inline(bold, [*marks, {"type": "bold"}]))
        else:
            nodes.extend(inline(m["italic"] or m["italic2"] or "", [*marks, {"type": "italic"}]))
        pos = m.end()
    if pos < len(text):
        nodes.append(_text(text[pos:], marks))
    return [n for n in nodes if n.get("text")]


def paragraph(text: str) -> dict[str, Any]:
    content = inline(text)
    return {"type": "paragraph", "content": content} if content else {"type": "paragraph"}


def _list(kind: str, items: list[str], start: int = 1) -> dict[str, Any]:
    node: dict[str, Any] = {
        "type": kind,
        "content": [{"type": "listItem", "content": [paragraph(i)]} for i in items],
    }
    if kind == "orderedList":
        node["attrs"] = {"start": start}
    return node


def markdown_to_doc(markdown: str) -> dict[str, Any]:
    lines = markdown.replace("\r\n", "\n").split("\n")
    blocks: list[dict[str, Any]] = []
    para: list[str] = []
    i = 0

    def flush() -> None:
        if para:
            blocks.append(paragraph(" ".join(s.strip() for s in para)))
            para.clear()

    while i < len(lines):
        line = lines[i]
        if not line.strip():
            flush()
            i += 1
            continue
        if _FENCE.match(line):
            flush()
            code: list[str] = []
            i += 1
            while i < len(lines) and not _FENCE.match(lines[i]):
                code.append(lines[i])
                i += 1
            i += 1
            block: dict[str, Any] = {"type": "codeBlock", "attrs": {"language": None}}
            if code:
                block["content"] = [{"type": "text", "text": "\n".join(code)}]
            blocks.append(block)
            continue
        if m := _HEADING.match(line):
            flush()
            level = min(len(m[1]), 3)
            content = inline(m[2].strip().rstrip("#").strip())
            blocks.append(
                {"type": "heading", "attrs": {"level": level}, **({"content": content} if content else {})}
            )
            i += 1
            continue
        if _RULE.match(line):
            flush()
            blocks.append({"type": "horizontalRule"})
            i += 1
            continue
        if _BULLET.match(line) or _NUMBERED.match(line):
            flush()
            numbered = _NUMBERED.match(line)
            kind = "orderedList" if numbered else "bulletList"
            start = int(numbered[1]) if numbered else 1
            pattern = _NUMBERED if numbered else _BULLET
            items: list[str] = []
            while i < len(lines) and (m2 := pattern.match(lines[i])):
                items.append(m2[2] if numbered else m2[1])
                i += 1
                # A wrapped continuation line belongs to the item.
                while (
                    i < len(lines)
                    and lines[i].startswith(("  ", "\t"))
                    and lines[i].strip()
                    and not _BULLET.match(lines[i])
                    and not _NUMBERED.match(lines[i])
                ):
                    items[-1] += " " + lines[i].strip()
                    i += 1
            blocks.append(_list(kind, items, start))
            continue
        if _QUOTE.match(line):
            flush()
            quoted: list[str] = []
            while i < len(lines) and (m3 := _QUOTE.match(lines[i])):
                quoted.append(m3[1])
                i += 1
            blocks.append({"type": "blockquote", "content": [paragraph(" ".join(quoted))]})
            continue
        para.append(line)
        i += 1
    flush()
    return {"type": "doc", "content": blocks or [{"type": "paragraph"}]}
