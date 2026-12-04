"""Docling PDF parsing (optional extra): page assembly, use during ingestion, and fallback."""

import dataclasses

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.db.models import Chunk, SourceStatus, SourceType
from app.llm.services import AIServices
from app.rag.parsing.docling_pdf import parse_pdf_pages
from app.services.ingestion import ingest
from tests.conftest import FakeStorage
from tests.helpers import make_pdf
from tests.test_ingestion import _deps, _file_source, _reload, _workspace


class FakeDocling:
    def __init__(self, pages: list[str] | None = None, *, fail: bool = False) -> None:
        self.calls = 0
        self._pages = pages or []
        self._fail = fail

    def pages(self, data: bytes) -> list[str]:
        self.calls += 1
        if self._fail:
            raise RuntimeError("layout model crashed")
        return self._pages


def test_pages_keep_numbers_and_headings_across_breaks() -> None:
    doc = parse_pdf_pages(
        [
            "# Annual report\n\n## Revenue\n\nRevenue grew 12%.",
            "| Region | Sales |\n|---|---|\n| EU | 40 |\n\nStill about revenue.",
            "## Costs\n\nCosts fell.",
        ]
    )
    assert doc.title == "Annual report"
    assert doc.page_count == 3
    body = {s.text: s for s in doc.segments if not s.is_heading}
    assert body["Revenue grew 12%."].page == 1
    # A page that starts mid-section stays under the previous heading.
    assert body["Still about revenue."].page == 2
    assert body["Still about revenue."].heading_path == ("Annual report", "Revenue")
    assert body["Costs fell."].heading_path == ("Annual report", "Costs")
    assert "| EU | 40 |" in next(t for t in body if "Region" in t)
    # The repeated headings aren't duplicated as segments.
    assert [s.text for s in doc.segments if s.is_heading] == ["Annual report", "Revenue", "Costs"]


async def test_ingestion_uses_docling_when_configured(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    workspace = await _workspace(db)
    source = await _file_source(db, storage, workspace, make_pdf(pages=2), SourceType.pdf, "Tables")
    docling = FakeDocling(
        ["# Tables\n\n| Plan | Price |\n|---|---|\n| Pro | 9 |", "Doclingmarker42 on page two."]
    )
    deps = dataclasses.replace(_deps(sessionmaker, storage, ai, events), pdf_converter=docling)
    await ingest(deps, source.id)

    stored = await _reload(db, source.id)
    assert stored.status == SourceStatus.ready, stored.error
    assert docling.calls == 1 and stored.page_count == 2
    chunks = (await db.scalars(select(Chunk).where(Chunk.source_id == source.id))).all()
    marker = next(c for c in chunks if "Doclingmarker42" in c.content)
    assert marker.locator.get("page_end", marker.locator["page"]) == 2


async def test_ingestion_falls_back_when_docling_fails(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    workspace = await _workspace(db)
    source = await _file_source(db, storage, workspace, make_pdf(pages=3), SourceType.pdf, "Guide")
    docling = FakeDocling(fail=True)
    deps = dataclasses.replace(_deps(sessionmaker, storage, ai, events), pdf_converter=docling)
    await ingest(deps, source.id)

    stored = await _reload(db, source.id)
    assert stored.status == SourceStatus.ready, stored.error
    assert docling.calls == 1 and stored.page_count == 3  # parsed by PyMuPDF instead
