"""PDF parsing with PyMuPDF: text per page, with headings detected from font size."""

from collections import Counter
from dataclasses import dataclass

import pymupdf

from app.rag.types import ParsedDocument, ParseError, Segment

_HEADING_RATIO = 1.2  # a line this much larger than body text is a heading
_MAX_HEADING_CHARS = 120
_MAX_HEADING_LEVELS = 3


@dataclass
class _Block:
    page: int
    text: str
    size: float


def _blocks(doc: pymupdf.Document) -> list[_Block]:
    blocks: list[_Block] = []
    for page_index in range(doc.page_count):
        page = doc.load_page(page_index)
        data = page.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)
        for block in data.get("blocks", []):
            lines: list[str] = []
            sizes: list[float] = []
            for line in block.get("lines", []):
                spans = line.get("spans", [])
                text = "".join(span.get("text", "") for span in spans).strip()
                if text:
                    lines.append(text)
                    sizes.extend(float(span.get("size", 0)) for span in spans if span.get("text", "").strip())
            if lines:
                blocks.append(_Block(page=page_index + 1, text=_join_lines(lines), size=max(sizes)))
    return blocks


def _join_lines(lines: list[str]) -> str:
    """Join a block's lines into a paragraph, undoing end-of-line hyphenation."""
    out = ""
    for line in lines:
        if out.endswith("-") and line[:1].islower():
            out = out[:-1] + line
        elif out:
            out += " " + line
        else:
            out = line
    return out


class ScannedPdf(ParseError):
    """The PDF has no text layer (a scan); its pages need OCR."""


def parse_pdf(data: bytes) -> ParsedDocument:
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except (RuntimeError, ValueError) as exc:
        raise ParseError("This PDF couldn't be opened. It may be damaged.") from exc
    with doc:
        if doc.needs_pass:
            raise ParseError("This PDF is password-protected. Remove the password and upload it again.")
        blocks = _blocks(doc)
        page_count = doc.page_count
        meta_title = (doc.metadata or {}).get("title") or None

    if not any(b.text.strip() for b in blocks):
        raise ScannedPdf("No text found in this PDF. It looks like a scanned document.")

    # Body size = the font size covering the most characters.
    weights: Counter[float] = Counter()
    for b in blocks:
        weights[round(b.size, 1)] += len(b.text)
    body_size = weights.most_common(1)[0][0]
    heading_sizes = sorted(
        {round(b.size, 1) for b in blocks if b.size >= body_size * _HEADING_RATIO}, reverse=True
    )[:_MAX_HEADING_LEVELS]
    level_of = {size: i for i, size in enumerate(heading_sizes)}

    segments: list[Segment] = []
    path: list[str] = []
    for b in blocks:
        level = level_of.get(round(b.size, 1))
        if level is not None and len(b.text) <= _MAX_HEADING_CHARS:
            path = [*path[:level], b.text]
            segments.append(Segment(text=b.text, page=b.page, heading_path=tuple(path), is_heading=True))
        else:
            segments.append(Segment(text=b.text, page=b.page, heading_path=tuple(path)))

    first_heading = next((s.text for s in segments if s.is_heading), None)
    return ParsedDocument(segments=segments, title=meta_title or first_heading, page_count=page_count)
