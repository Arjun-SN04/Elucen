"""Prompt assembly and citation handling for answers (docs/RAG.md, "Generation").

Source text is untrusted: it is wrapped in <source> delimiters, and anything in it that
looks like a delimiter is neutralised so a document can't close the block early.
"""

import re
from dataclasses import dataclass
from html import escape
from typing import Any

from app.llm.client import ChatMessage
from app.llm.prompts import ANSWER, CONDENSE, SUGGEST, load_prompt
from app.rag.retrieval import ContextItem

QUOTE_CHARS = 280
HISTORY_MESSAGES = 6
HISTORY_CHARS = 1500

_DELIMITER = re.compile(r"<\s*/?\s*(sources?|question)\b", re.IGNORECASE)
_MARKER = re.compile(r"\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]")


@dataclass(frozen=True)
class HistoryMessage:
    role: str
    content: str


def location_label(locator: dict[str, Any]) -> str:
    """Human-readable location: "p. 3", "pp. 3-4", "12:05" or a heading path."""
    page, page_end = locator.get("page"), locator.get("page_end")
    if page is not None:
        return f"pp. {page}-{page_end}" if page_end and page_end != page else f"p. {page}"
    start = locator.get("start_ms")
    if start is not None:
        seconds = int(start) // 1000
        hours, rem = divmod(seconds, 3600)
        minutes, secs = divmod(rem, 60)
        return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes}:{secs:02d}"
    heading = locator.get("heading_path")
    if heading:
        return " > ".join(heading)
    return ""


def _neutralise(text: str) -> str:
    return _DELIMITER.sub(lambda m: m.group(0).replace("<", "&lt;"), text)


def format_context(items: list[ContextItem]) -> str:
    if not items:
        return "<sources>\n(no relevant sources were found)\n</sources>"
    blocks = []
    for item in items:
        title = escape(item.source_title, quote=True)
        location = escape(location_label(item.locator), quote=True)
        blocks.append(
            f'<source id="{item.marker}" title="{title}" location="{location}">\n'
            f"{_neutralise(item.content)}\n</source>"
        )
    return "<sources>\n" + "\n\n".join(blocks) + "\n</sources>"


def _history(history: list[HistoryMessage]) -> list[ChatMessage]:
    recent = history[-HISTORY_MESSAGES:]
    messages = []
    for message in recent:
        content = _MARKER.sub("", message.content).strip()
        if len(content) > HISTORY_CHARS:
            content = content[:HISTORY_CHARS] + "…"
        messages.append(ChatMessage(role=message.role, content=content))
    return messages


def answer_messages(
    question: str, items: list[ContextItem], history: list[HistoryMessage]
) -> list[ChatMessage]:
    user = f"{format_context(items)}\n\nQuestion: {question}"
    return [ChatMessage("system", load_prompt(ANSWER)), *_history(history), ChatMessage("user", user)]


def condense_messages(question: str, history: list[HistoryMessage]) -> list[ChatMessage]:
    lines = [
        f"{m.role.capitalize()}: {_MARKER.sub('', m.content).strip()[:600]}"
        for m in history[-HISTORY_MESSAGES:]
    ]
    conversation = "\n".join(lines)
    return [
        ChatMessage("system", load_prompt(CONDENSE)),
        ChatMessage("user", f"Conversation:\n{conversation}\n\nFollow-up question: {question}"),
    ]


def suggest_messages(title: str, excerpt: str) -> list[ChatMessage]:
    return [
        ChatMessage("system", load_prompt(SUGGEST)),
        ChatMessage("user", f'Document: "{title}"\n\n<excerpt>\n{_neutralise(excerpt)}\n</excerpt>'),
    ]


def parse_questions(text: str, *, limit: int = 3) -> list[str]:
    questions = []
    for line in text.splitlines():
        line = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", line).strip().strip('"')
        if line and len(line) <= 200:
            questions.append(line if line.endswith("?") else f"{line}?")
    return questions[:limit]


def cited_markers(answer: str) -> list[int]:
    """Citation numbers in order of first appearance: "[2] ... [1, 2]" -> [2, 1]."""
    seen: list[int] = []
    for match in _MARKER.finditer(answer):
        for part in match.group(1).split(","):
            number = int(part)
            if number not in seen:
                seen.append(number)
    return seen


def snippet(content: str, limit: int = QUOTE_CHARS) -> str:
    text = " ".join(content.split())
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0]
    return cut + "…"


def citation_payload(item: ContextItem) -> dict[str, Any]:
    return {
        "marker": item.marker,
        "chunk_id": str(item.chunk_id),
        "source_id": str(item.source_id),
        "source_title": item.source_title,
        "source_type": item.source_type.value,
        "locator": item.citation_locator,
        "quote": snippet(item.citation_content),
    }


def resolve_citations(answer: str, items: list[ContextItem]) -> list[dict[str, Any]]:
    """Citations for the markers the answer actually used (unknown numbers are dropped)."""
    by_marker = {item.marker: item for item in items}
    return [citation_payload(by_marker[n]) for n in cited_markers(answer) if n in by_marker]
