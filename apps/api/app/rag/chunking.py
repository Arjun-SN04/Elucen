"""Structure-aware chunking (docs/RAG.md, "Chunking").

Every chunk is a contiguous slice of the source's full text, so its locator's
char_start/char_end can be used to highlight it in the source viewer.

- Documents: segments (headings and paragraphs) are packed into chunks of about
  500-800 tokens, with about 15% overlap carried into the next chunk. A new section
  (heading) starts a new chunk once the current one has some substance. A chunk that
  spans pages records both `page` and `page_end`.
- Transcripts: windows of 60-90 seconds, closed at a sentence end where possible.
"""

import re
from dataclasses import dataclass, field
from typing import Any

from app.rag.tokens import count_tokens
from app.rag.types import ParsedDocument, Segment

MIN_TOKENS = 500
MAX_TOKENS = 800
OVERLAP_RATIO = 0.15
# A heading closes the current chunk only if it already has this many tokens; this keeps short
# sections together instead of producing tiny chunks.
SECTION_BREAK_MIN_TOKENS = MIN_TOKENS // 2

TRANSCRIPT_MIN_MS = 60_000
TRANSCRIPT_MAX_MS = 90_000

_DOC_SEPARATOR = "\n\n"
_TRANSCRIPT_SEPARATOR = "\n"
_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")
_ENDS_SENTENCE = re.compile(r"[.!?…][\"')\]]*$")


@dataclass(frozen=True)
class ChunkDraft:
    ordinal: int
    content: str
    token_count: int
    locator: dict[str, Any]
    heading_path: tuple[str, ...] = ()


@dataclass
class _Unit:
    start: int
    end: int
    tokens: int
    segment: Segment


@dataclass
class ChunkedDocument:
    text: str
    chunks: list[ChunkDraft] = field(default_factory=list)
    # page_starts[i] is the char offset in `text` where page i+1 begins (paged sources only).
    page_starts: list[int] = field(default_factory=list)


def build_text(doc: ParsedDocument) -> tuple[str, list[tuple[int, int]]]:
    """Join segments into the source's full text; returns it and each segment's char range."""
    separator = _TRANSCRIPT_SEPARATOR if doc.is_transcript else _DOC_SEPARATOR
    parts: list[str] = []
    ranges: list[tuple[int, int]] = []
    offset = 0
    for i, segment in enumerate(doc.segments):
        if i:
            parts.append(separator)
            offset += len(separator)
        parts.append(segment.text)
        ranges.append((offset, offset + len(segment.text)))
        offset += len(segment.text)
    return "".join(parts), ranges


def _split_long(text: str, start: int, segment: Segment) -> list[_Unit]:
    """Split a segment that is too long for one chunk at sentence ends (or words, as a last resort)."""
    pieces: list[tuple[int, int]] = []
    cursor = 0
    for match in _SENTENCE_END.finditer(text):
        pieces.append((cursor, match.start()))
        cursor = match.end()
    pieces.append((cursor, len(text)))

    units: list[_Unit] = []
    for piece_start, piece_end in pieces:
        piece = text[piece_start:piece_end]
        if not piece.strip():
            continue
        tokens = count_tokens(piece)
        if tokens <= MAX_TOKENS:
            units.append(_Unit(start + piece_start, start + piece_end, tokens, segment))
            continue
        # A "sentence" longer than a chunk: cut by words into roughly MAX_TOKENS/2 pieces.
        words = list(re.finditer(r"\S+", piece))
        step = max(1, len(words) * (MAX_TOKENS // 2) // tokens)
        for i in range(0, len(words), step):
            group = words[i : i + step]
            a, b = group[0].start(), group[-1].end()
            units.append(
                _Unit(start + piece_start + a, start + piece_start + b, count_tokens(piece[a:b]), segment)
            )
    return units


def _units(doc: ParsedDocument, ranges: list[tuple[int, int]]) -> list[_Unit]:
    units: list[_Unit] = []
    for segment, (start, end) in zip(doc.segments, ranges, strict=True):
        tokens = count_tokens(segment.text)
        if tokens > MAX_TOKENS:
            units.extend(_split_long(segment.text, start, segment))
        else:
            units.append(_Unit(start, end, tokens, segment))
    return units


def _doc_locator(units: list[_Unit]) -> tuple[dict[str, Any], tuple[str, ...]]:
    pages = [u.segment.page for u in units if u.segment.page is not None]
    body = next((u for u in units if not u.segment.is_heading), units[0])
    locator: dict[str, Any] = {"char_start": units[0].start, "char_end": units[-1].end}
    if pages:
        locator["page"] = min(pages)
        if max(pages) != min(pages):
            locator["page_end"] = max(pages)
    heading_path = body.segment.heading_path
    if heading_path:
        locator["heading_path"] = list(heading_path)
    return locator, heading_path


def _tail_sentences(text: str, unit: _Unit, budget: int) -> _Unit | None:
    """The last sentences of `unit` that fit in `budget` tokens, as a partial unit."""
    body = text[unit.start : unit.end]
    starts = [m.end() for m in _SENTENCE_END.finditer(body)]
    for offset in starts:  # earliest start first = longest tail that still fits
        tail = body[offset:]
        tokens = count_tokens(tail)
        if tokens <= budget and tail.strip():
            return _Unit(unit.start + offset, unit.end, tokens, unit.segment)
    return None


def _overlap(text: str, units: list[_Unit], chunk_tokens: int) -> list[_Unit]:
    """Trailing text (at most ~15% of the chunk) to repeat at the start of the next chunk:
    whole trailing units when they fit, otherwise the last sentences of the final unit."""
    budget = int(chunk_tokens * OVERLAP_RATIO)
    carried: list[_Unit] = []
    total = 0
    for unit in reversed(units[1:]):  # never carry the whole chunk
        if unit.segment.is_heading or total + unit.tokens > budget:
            if not carried and not unit.segment.is_heading:
                tail = _tail_sentences(text, unit, budget)
                return [tail] if tail else []
            break
        carried.insert(0, unit)
        total += unit.tokens
    return carried


def _chunk_document(doc: ParsedDocument, text: str, ranges: list[tuple[int, int]]) -> list[ChunkDraft]:
    chunks: list[ChunkDraft] = []
    current: list[_Unit] = []
    current_tokens = 0
    new_material = False  # whether `current` holds anything beyond the carried-over overlap

    def emit(*, carry: bool) -> None:
        nonlocal current, current_tokens, new_material
        if not current or not new_material:
            current, current_tokens, new_material = [], 0, False
            return
        content = text[current[0].start : current[-1].end]
        locator, heading_path = _doc_locator(current)
        chunks.append(
            ChunkDraft(
                ordinal=len(chunks),
                content=content,
                token_count=count_tokens(content),
                locator=locator,
                heading_path=heading_path,
            )
        )
        current = _overlap(text, current, current_tokens) if carry else []
        current_tokens = sum(u.tokens for u in current)
        new_material = False

    for unit in _units(doc, ranges):
        if unit.segment.is_heading and current_tokens >= SECTION_BREAK_MIN_TOKENS:
            emit(carry=False)
        elif current and current_tokens + unit.tokens > MAX_TOKENS:
            emit(carry=True)
            # The overlap plus this unit may still not fit; drop overlap rather than overflow.
            if current_tokens + unit.tokens > MAX_TOKENS:
                current, current_tokens = [], 0
        current.append(unit)
        current_tokens += unit.tokens
        new_material = True
    emit(carry=False)
    return chunks


def _chunk_transcript(doc: ParsedDocument, text: str, ranges: list[tuple[int, int]]) -> list[ChunkDraft]:
    chunks: list[ChunkDraft] = []
    window: list[tuple[Segment, tuple[int, int]]] = []

    def emit() -> None:
        if not window:
            return
        first, last = window[0], window[-1]
        content = text[first[1][0] : last[1][1]]
        chunks.append(
            ChunkDraft(
                ordinal=len(chunks),
                content=content,
                token_count=count_tokens(content),
                locator={
                    "start_ms": first[0].start_ms,
                    "end_ms": last[0].end_ms,
                    "char_start": first[1][0],
                    "char_end": last[1][1],
                },
            )
        )
        window.clear()

    for segment, span in zip(doc.segments, ranges, strict=True):
        window.append((segment, span))
        start = window[0][0].start_ms or 0
        elapsed = (segment.end_ms or 0) - start
        if elapsed >= TRANSCRIPT_MAX_MS or (
            elapsed >= TRANSCRIPT_MIN_MS and _ENDS_SENTENCE.search(segment.text)
        ):
            emit()
    emit()
    return chunks


def page_starts(doc: ParsedDocument, ranges: list[tuple[int, int]]) -> list[int]:
    """Char offset where each page starts. Pages without text start where the next text does."""
    if not doc.page_count:
        return []
    starts: dict[int, int] = {}
    for segment, (start, _) in zip(doc.segments, ranges, strict=True):
        if segment.page is not None and segment.page not in starts:
            starts[segment.page] = start
    result: list[int] = []
    next_start = ranges[-1][1] if ranges else 0
    for page in range(doc.page_count, 0, -1):
        next_start = starts.get(page, next_start)
        result.append(next_start)
    return result[::-1]


def chunk_document(doc: ParsedDocument) -> ChunkedDocument:
    text, ranges = build_text(doc)
    if doc.is_transcript:
        return ChunkedDocument(text=text, chunks=_chunk_transcript(doc, text, ranges))
    return ChunkedDocument(
        text=text, chunks=_chunk_document(doc, text, ranges), page_starts=page_starts(doc, ranges)
    )


def embedding_text(title: str, chunk: ChunkDraft) -> str:
    """What gets embedded: a short context header, then the raw chunk text."""
    header = title
    if chunk.heading_path:
        header += "\n" + " > ".join(chunk.heading_path)
    return f"{header}\n\n{chunk.content}"
