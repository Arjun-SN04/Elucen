"""Optional PDF parsing with Docling (https://github.com/docling-project/docling).

Docling understands page layout: multi-column text, tables and reading order, with built-in
OCR for scanned pages. It is a large install (PyTorch and layout models), so it's an extra:
`uv sync --extra docling` and `PDF_PARSER=docling`. Without it, PDFs use PyMuPDF and the
vision-model OCR in `media.py`.
"""

import functools
import io
from typing import Any, Protocol

import structlog

from app.rag.parsing.text import parse_text
from app.rag.types import ParsedDocument, ParseError, Segment

log = structlog.get_logger(__name__)


class PdfConverter(Protocol):
    """Turns a PDF into Markdown, one string per page (page 1 first)."""

    def pages(self, data: bytes) -> list[str]: ...


class DoclingConverter:
    """Docling's `DocumentConverter`, loaded once and reused (model loading takes seconds)."""

    def __init__(self) -> None:
        from docling.document_converter import DocumentConverter  # imported lazily: optional extra

        self._converter: Any = DocumentConverter()

    def pages(self, data: bytes) -> list[str]:
        from docling.datamodel.base_models import DocumentStream

        result = self._converter.convert(DocumentStream(name="source.pdf", stream=io.BytesIO(data)))
        document = result.document
        count = document.num_pages()
        if count == 0:
            return [document.export_to_markdown()]
        return [document.export_to_markdown(page_no=n) for n in range(1, count + 1)]


@functools.cache
def load_docling() -> PdfConverter | None:
    """Docling if it's installed, else None (with a warning, since it was asked for). Loaded once
    per process: each ingestion task reuses it."""
    try:
        return DoclingConverter()
    except ImportError:
        log.warning("docling_not_installed", hint="uv sync --extra docling")
        return None


def parse_pdf_pages(pages: list[str]) -> ParsedDocument:
    """Per-page Markdown into one document. Headings carry over page breaks."""
    segments: list[Segment] = []
    path: tuple[str, ...] = ()
    for number, markdown in enumerate(pages, start=1):
        # Repeat the current heading path so a page that starts mid-section stays under it.
        prefix = "".join(f"{'#' * (i + 1)} {h}\n\n" for i, h in enumerate(path))
        parsed = parse_text(prefix + markdown, markdown=True)
        for s in parsed.segments[len(path) :]:
            segments.append(
                Segment(text=s.text, page=number, heading_path=s.heading_path, is_heading=s.is_heading)
            )
        if parsed.segments:
            path = parsed.segments[-1].heading_path
    if not any(s.text.strip() and not s.is_heading for s in segments):
        raise ParseError("No text found in this PDF.")
    title = next((s.text for s in segments if s.is_heading), None)
    return ParsedDocument(segments=segments, title=title, page_count=len(pages))
