"""PowerPoint, Excel, CSV and EPUB parsing into the common `ParsedDocument`."""

import csv
import io
import posixpath
import zipfile
from collections.abc import Iterable

from lxml import etree, html

from app.rag.types import ParsedDocument, ParseError, Segment

MAX_ROWS = 5000
ROWS_PER_SEGMENT = 20
MAX_CELL = 300


# ---------------------------------------------------------------------------- PowerPoint


def parse_pptx(data: bytes) -> ParsedDocument:
    """One "page" per slide: the slide title becomes a heading, then its text and speaker notes."""
    from pptx import Presentation

    try:
        deck = Presentation(io.BytesIO(data))
    except Exception as exc:
        raise ParseError("This presentation couldn't be opened. It may be damaged.") from exc
    segments: list[Segment] = []
    for number, slide in enumerate(deck.slides, start=1):
        title_shape = slide.shapes.title
        title = (
            title_shape.text_frame.text.strip()
            if title_shape is not None and title_shape.has_text_frame
            else ""
        ) or f"Slide {number}"
        segments.append(Segment(text=title, page=number, heading_path=(title,), is_heading=True))
        for shape in slide.shapes:
            if shape is title_shape:
                continue
            texts: list[str] = []
            if shape.has_text_frame:
                texts = [p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip()]
            elif getattr(shape, "has_table", False) and shape.has_table:
                texts = [" | ".join(c.text.strip() for c in row.cells) for row in shape.table.rows]
            if texts:
                segments.append(Segment(text="\n".join(texts), page=number, heading_path=(title,)))
        if slide.has_notes_slide:
            notes = (
                slide.notes_slide.notes_text_frame.text.strip() if slide.notes_slide.notes_text_frame else ""
            )
            if notes:
                segments.append(Segment(text=f"Speaker notes: {notes}", page=number, heading_path=(title,)))
    core_title = (deck.core_properties.title or "").strip() or None
    return ParsedDocument(segments=segments, title=core_title, page_count=len(deck.slides))


# ---------------------------------------------------------------------------- tables


def _clean(value: object) -> str:
    text = "" if value is None else str(value).strip()
    return text[:MAX_CELL]


def _table_segments(name: str, rows: Iterable[list[str]]) -> list[Segment]:
    """Rows as "Header: value; Header: value" lines, grouped so each passage keeps its headers."""
    rows_iter = iter(rows)
    header: list[str] | None = None
    for row in rows_iter:
        if any(row):
            header = [h or f"Column {i + 1}" for i, h in enumerate(row)]
            break
    if header is None:
        return []
    segments = [Segment(text=name, heading_path=(name,), is_heading=True)]
    batch: list[str] = []
    count = 0
    for row in rows_iter:
        if count >= MAX_ROWS:
            break
        if not any(row):
            continue
        count += 1
        pairs = [
            f"{header[i] if i < len(header) else f'Column {i + 1}'}: {v}" for i, v in enumerate(row) if v
        ]
        batch.append("; ".join(pairs))
        if len(batch) >= ROWS_PER_SEGMENT:
            segments.append(Segment(text="\n".join(batch), heading_path=(name,)))
            batch = []
    if batch:
        segments.append(Segment(text="\n".join(batch), heading_path=(name,)))
    return segments


def parse_xlsx(data: bytes) -> ParsedDocument:
    from openpyxl import load_workbook

    try:
        book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise ParseError("This spreadsheet couldn't be opened. It may be damaged.") from exc
    segments: list[Segment] = []
    try:
        for sheet in book.worksheets:
            rows = ([_clean(v) for v in row] for row in sheet.iter_rows(values_only=True))
            segments.extend(_table_segments(sheet.title, rows))
    finally:
        book.close()
    return ParsedDocument(segments=segments)


def parse_csv(text: str, name: str = "Table") -> ParsedDocument:
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = ([_clean(v) for v in row] for row in csv.reader(io.StringIO(text), dialect))
    return ParsedDocument(segments=_table_segments(name, rows))


# ---------------------------------------------------------------------------- EPUB

_HEADINGS = {"h1": 1, "h2": 2, "h3": 3}


def parse_epub(data: bytes) -> ParsedDocument:
    """Chapters in reading order (the OPF spine); h1-h3 become headings."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
        container = etree.fromstring(archive.read("META-INF/container.xml"))
        opf_path = container.xpath("//*[local-name()='rootfile']/@full-path")[0]
        opf = etree.fromstring(archive.read(opf_path))
    except (KeyError, IndexError, zipfile.BadZipFile, etree.XMLSyntaxError) as exc:
        raise ParseError("This EPUB couldn't be read. It may be damaged or DRM-protected.") from exc
    base = posixpath.dirname(opf_path)
    manifest = {
        item.get("id"): item.get("href")
        for item in opf.xpath("//*[local-name()='manifest']/*[local-name()='item']")
    }
    spine = [i.get("idref") for i in opf.xpath("//*[local-name()='spine']/*[local-name()='itemref']")]
    title = (opf.xpath("string(//*[local-name()='metadata']/*[local-name()='title'])") or "").strip() or None

    segments: list[Segment] = []
    path: list[tuple[int, str]] = []
    for idref in spine:
        href = manifest.get(idref)
        if not href:
            continue
        try:
            doc = html.fromstring(archive.read(posixpath.normpath(posixpath.join(base, href))))
        except (KeyError, etree.ParserError, ValueError):
            continue
        for el in doc.iter("h1", "h2", "h3", "p", "li", "blockquote", "pre"):
            text = " ".join(el.text_content().split())
            if not text:
                continue
            level = _HEADINGS.get(str(el.tag))
            if level:
                path = [(lvl, t) for lvl, t in path if lvl < level] + [(level, text)]
                segments.append(Segment(text=text, heading_path=tuple(t for _, t in path), is_heading=True))
            else:
                segments.append(Segment(text=text, heading_path=tuple(t for _, t in path)))
    if not segments:
        raise ParseError("No text found in this EPUB. It may be DRM-protected.")
    return ParsedDocument(segments=segments, title=title)
