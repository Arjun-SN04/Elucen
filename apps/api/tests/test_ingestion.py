import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import undefer

from app.core.events import MemoryEventBus
from app.db.models import (
    Chunk,
    Role,
    Source,
    SourceStatus,
    SourceType,
    UsageEvent,
    Workspace,
    WorkspaceMember,
)
from app.llm.services import AIServices
from app.rag.parsing.media import FakePageReader, FakeTranscriber
from app.services.ingestion import IngestionDeps, ingest
from tests.conftest import FakeStorage
from tests.helpers import make_docx, make_pdf


async def _workspace(db: AsyncSession) -> Workspace:
    workspace = Workspace(name="Lab", slug=f"lab-{uuid.uuid4().hex[:6]}", owner_id="user_alice")
    db.add(workspace)
    await db.flush()
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id="user_alice", role=Role.owner))
    await db.commit()
    return workspace


async def _file_source(
    db: AsyncSession, storage: FakeStorage, workspace: Workspace, data: bytes, type_: SourceType, title: str
) -> Source:
    key = f"workspaces/{workspace.id}/uploads/{uuid.uuid4()}/file"
    storage.objects[key] = data
    source = Source(
        workspace_id=workspace.id,
        type=type_,
        title=title,
        storage_key=key,
        size_bytes=len(data),
        created_by="user_alice",
        metadata_={"title_locked": True},
    )
    db.add(source)
    await db.commit()
    return source


async def _reload(db: AsyncSession, source_id: uuid.UUID) -> Source:
    source = await db.scalar(
        select(Source)
        .where(Source.id == source_id)
        .options(undefer(Source.text))
        .execution_options(populate_existing=True)
    )
    assert source is not None
    return source


def _deps(
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> IngestionDeps:
    return IngestionDeps(
        sessionmaker=sessionmaker,
        storage=storage,
        embedder=ai.embedder,
        fast_chat=ai.fast,
        events=events,
        max_upload_bytes=50 * 1024 * 1024,
        embedding_batch_size=16,
        transcriber=FakeTranscriber(),
        page_reader=FakePageReader(),
    )


async def test_fifty_page_pdf_reaches_ready_with_progress(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    workspace = await _workspace(db)
    source = await _file_source(db, storage, workspace, make_pdf(pages=50), SourceType.pdf, "Field guide")

    await ingest(_deps(sessionmaker, storage, ai, events), source.id)

    stored = await _reload(db, source.id)
    assert stored is not None
    assert stored.status == SourceStatus.ready, stored.error
    assert stored.progress == 100
    assert stored.page_count == 50
    assert stored.title == "Field guide"  # the user's title wins over the PDF's
    assert stored.content_hash and len(stored.content_hash) == 64
    chunks = list(
        (await db.scalars(select(Chunk).where(Chunk.source_id == source.id).order_by(Chunk.ordinal))).all()
    )
    assert stored.chunk_count == len(chunks) > 5
    assert all(len(c.embedding) == 1536 for c in chunks)
    page_30 = next(c for c in chunks if "Marker030" in c.content)
    assert page_30.locator["page"] <= 30 <= page_30.locator.get("page_end", page_30.locator["page"])
    assert stored.text is not None
    assert stored.text[page_30.locator["char_start"] : page_30.locator["char_end"]] == page_30.content
    assert stored.metadata_["suggested_questions"]

    progress = [e for wid, e in events.published if wid == workspace.id]
    statuses = [e["status"] for e in progress]
    assert statuses[0] == "processing" and statuses[-1] == "ready"
    values = [e["progress"] for e in progress]
    assert values == sorted(values), "progress only moves forward"
    assert any("Embedding" in e["message"] for e in progress)

    usage = await db.scalar(
        select(func.count()).select_from(UsageEvent).where(UsageEvent.workspace_id == workspace.id)
    )
    assert usage == 1


async def test_docx_is_ingested(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    workspace = await _workspace(db)
    source = await _file_source(db, storage, workspace, make_docx(), SourceType.docx, "Report")
    await ingest(_deps(sessionmaker, storage, ai, events), source.id)
    stored = await _reload(db, source.id)
    assert stored is not None and stored.status == SourceStatus.ready, stored and stored.error
    chunk = await db.scalar(select(Chunk).where(Chunk.source_id == source.id))
    assert chunk is not None and "Revenue grew" in chunk.content


async def test_file_whose_content_does_not_match_its_type_fails(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    workspace = await _workspace(db)
    source = await _file_source(
        db, storage, workspace, b"\x89PNG\r\n\x1a\nbinary\x00", SourceType.pdf, "Photo"
    )
    await ingest(_deps(sessionmaker, storage, ai, events), source.id)
    stored = await _reload(db, source.id)
    assert stored is not None
    assert stored.status == SourceStatus.failed
    assert stored.error and "supported" in stored.error
    assert events.published[-1][1]["status"] == "failed"
    assert await db.scalar(select(func.count()).select_from(Chunk).where(Chunk.source_id == source.id)) == 0


async def test_duplicate_content_in_the_same_workspace_fails(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    workspace = await _workspace(db)
    data = make_pdf(pages=2)
    first = await _file_source(db, storage, workspace, data, SourceType.pdf, "Original")
    second = await _file_source(db, storage, workspace, data, SourceType.pdf, "Copy")
    deps = _deps(sessionmaker, storage, ai, events)
    await ingest(deps, first.id)
    await ingest(deps, second.id)
    copy = await _reload(db, second.id)
    assert copy is not None and copy.status == SourceStatus.failed
    assert copy.error == 'This content is already in your workspace as "Original".'

    # The same file in another workspace is fine.
    other = await _workspace(db)
    third = await _file_source(db, storage, other, data, SourceType.pdf, "Elsewhere")
    await ingest(deps, third.id)
    elsewhere = await _reload(db, third.id)
    assert elsewhere is not None and elsewhere.status == SourceStatus.ready


async def test_ingesting_twice_replaces_chunks(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    workspace = await _workspace(db)
    source = await _file_source(db, storage, workspace, make_pdf(pages=3), SourceType.pdf, "Guide")
    deps = _deps(sessionmaker, storage, ai, events)
    await ingest(deps, source.id)
    first_count = await db.scalar(select(func.count()).select_from(Chunk).where(Chunk.source_id == source.id))
    stored = await db.get(Source, source.id)
    stored.status = SourceStatus.pending  # e.g. a retry
    await db.commit()
    await ingest(deps, source.id)
    second_count = await db.scalar(
        select(func.count()).select_from(Chunk).where(Chunk.source_id == source.id)
    )
    assert first_count == second_count


async def test_archived_sources_are_skipped(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    from app.db.base import utcnow

    workspace = await _workspace(db)
    source = await _file_source(db, storage, workspace, make_pdf(pages=1), SourceType.pdf, "Gone")
    source.archived_at = utcnow()
    await db.commit()
    await ingest(_deps(sessionmaker, storage, ai, events), source.id)
    assert events.published == []
