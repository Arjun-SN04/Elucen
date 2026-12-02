"""Reading the editor's document (Tiptap/ProseMirror JSON): plain text for search, segments for
indexing, and the pages it links to."""

import uuid
from contextlib import suppress
from typing import Any

from app.rag.types import ParsedDocument, Segment

_BLOCK_TYPES = {
    "paragraph",
    "heading",
    "blockquote",
    "codeBlock",
    "listItem",
    "taskItem",
    "callout",
    "details",
    "detailsSummary",
    "detailsContent",
    "tableCell",
    "tableHeader",
}


def _inline_text(node: dict[str, Any]) -> str:
    kind = node.get("type")
    if kind == "text":
        return str(node.get("text", ""))
    if kind == "hardBreak":
        return "\n"
    if kind == "mention":
        attrs = node.get("attrs") or {}
        return str(attrs.get("label") or "")
    return "".join(_inline_text(child) for child in node.get("content") or [] if isinstance(child, dict))


def _blocks(node: dict[str, Any]) -> list[tuple[str, str, int]]:
    """(type, text, heading level) for every text block, in reading order."""
    kind = node.get("type")
    children = [c for c in node.get("content") or [] if isinstance(c, dict)]
    if kind in ("paragraph", "heading", "codeBlock"):
        text = _inline_text(node).strip()
        level = int((node.get("attrs") or {}).get("level") or 0) if kind == "heading" else 0
        return [(kind, text, level)] if text else []
    out: list[tuple[str, str, int]] = []
    for child in children:
        out.extend(_blocks(child))
    return out


def plain_text(doc: dict[str, Any] | None) -> str:
    if not doc:
        return ""
    return "\n\n".join(text for _, text, _ in _blocks(doc))


def parsed_document(title: str, doc: dict[str, Any] | None) -> ParsedDocument:
    """Headings become heading segments (so passages carry their section), the rest body text."""
    segments: list[Segment] = []
    path: list[tuple[int, str]] = []
    for kind, text, level in _blocks(doc or {}):
        if kind == "heading":
            path = [(lvl, t) for lvl, t in path if lvl < level] + [(level, text)]
            segments.append(Segment(text=text, heading_path=tuple(t for _, t in path), is_heading=True))
        else:
            segments.append(Segment(text=text, heading_path=tuple(t for _, t in path)))
    return ParsedDocument(segments=segments, title=title or "Untitled")


def linked_page_ids(doc: dict[str, Any] | None) -> set[uuid.UUID]:
    """Pages @mentioned in the document."""
    found: set[uuid.UUID] = set()

    def walk(node: dict[str, Any]) -> None:
        if node.get("type") == "mention":
            attrs = node.get("attrs") or {}
            if attrs.get("kind", "page") == "page":
                with suppress(ValueError):
                    found.add(uuid.UUID(str(attrs.get("id"))))
        for child in node.get("content") or []:
            if isinstance(child, dict):
                walk(child)

    if doc:
        walk(doc)
    return found
