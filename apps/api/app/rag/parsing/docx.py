"""DOCX parsing with python-docx, keeping the heading hierarchy. Tables become text rows."""

import io
import re
import zipfile

import docx
from docx.document import Document as DocxDocument
from docx.table import Table
from docx.text.paragraph import Paragraph

from app.rag.types import ParsedDocument, ParseError, Segment

_HEADING_STYLE = re.compile(r"^(?:Heading|Überschrift|Titre)\s*(\d)$", re.IGNORECASE)


def _heading_level(paragraph: Paragraph) -> int | None:
    style = paragraph.style.name if paragraph.style is not None else ""
    if style == "Title":
        return 0
    match = _HEADING_STYLE.match(style or "")
    return int(match.group(1)) if match else None


def _table_text(table: Table) -> str:
    rows: list[str] = []
    for row in table.rows:
        cells = [cell.text.strip() for cell in row.cells]
        if any(cells):
            rows.append(" | ".join(cells))
    return "\n".join(rows)


def parse_docx(data: bytes) -> ParsedDocument:
    try:
        document: DocxDocument = docx.Document(io.BytesIO(data))
    except (KeyError, ValueError, zipfile.BadZipFile) as exc:
        raise ParseError("This Word document couldn't be opened. It may be damaged.") from exc

    segments: list[Segment] = []
    path: list[str] = []
    levels: list[int] = []
    for item in document.iter_inner_content():
        if isinstance(item, Table):
            text = _table_text(item)
            if text:
                segments.append(Segment(text=text, heading_path=tuple(path)))
            continue
        text = item.text.strip()
        if not text:
            continue
        level = _heading_level(item)
        if level is None:
            segments.append(Segment(text=text, heading_path=tuple(path)))
            continue
        while levels and levels[-1] >= level:
            levels.pop()
            path.pop()
        levels.append(level)
        path.append(text)
        segments.append(Segment(text=text, heading_path=tuple(path), is_heading=True))

    if not segments:
        raise ParseError("This Word document has no text.")
    title = document.core_properties.title or next((s.text for s in segments if s.is_heading), None)
    return ParsedDocument(segments=segments, title=title or None)
