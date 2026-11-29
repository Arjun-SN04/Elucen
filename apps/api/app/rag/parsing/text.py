"""Plain text and Markdown parsing: paragraphs, plus ATX headings (`#`) for Markdown."""

import re

from app.rag.types import ParsedDocument, ParseError, Segment

_ATX_HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
_FENCE = re.compile(r"^\s*(```|~~~)")
_EMPHASIS = re.compile(r"(\*{1,3}|_{1,3})(\S(?:.*?\S)?)\1")


def plain_heading(text: str) -> str:
    """Heading text without Markdown emphasis: "*Black Clover* manga" -> "Black Clover manga"."""
    return _EMPHASIS.sub(r"\2", text).strip()


def decode_text(data: bytes) -> str:
    text = data.decode("utf-8", errors="replace").lstrip("﻿")
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _paragraphs(lines: list[str]) -> list[str]:
    paragraphs: list[str] = []
    current: list[str] = []
    for line in lines:
        if line.strip():
            current.append(line.rstrip())
        elif current:
            paragraphs.append("\n".join(current).strip())
            current = []
    if current:
        paragraphs.append("\n".join(current).strip())
    return paragraphs


def parse_text(text: str, *, markdown: bool) -> ParsedDocument:
    segments: list[Segment] = []
    path: list[str] = []
    levels: list[int] = []
    buffer: list[str] = []
    in_fence = False

    def flush() -> None:
        for paragraph in _paragraphs(buffer):
            segments.append(Segment(text=paragraph, heading_path=tuple(path)))
        buffer.clear()

    for line in text.split("\n"):
        if markdown and _FENCE.match(line):
            in_fence = not in_fence
            buffer.append(line)
            continue
        match = _ATX_HEADING.match(line) if markdown and not in_fence else None
        if match is None:
            buffer.append(line)
            continue
        flush()
        level, heading = len(match.group(1)), plain_heading(match.group(2))
        while levels and levels[-1] >= level:
            levels.pop()
            path.pop()
        levels.append(level)
        path.append(heading)
        segments.append(Segment(text=heading, heading_path=tuple(path), is_heading=True))
    flush()

    if not segments:
        raise ParseError("This file has no text.")
    title = next((s.text for s in segments if s.is_heading), None) if markdown else None
    return ParsedDocument(segments=segments, title=title)
