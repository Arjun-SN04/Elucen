"""Picking sources for audio overviews and study sets, and sampling their text.

Both read whole sources rather than searching them, so passages are spread evenly over each
source (start, middle and end) within a token budget.
"""

import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.models import Chunk, Source, SourceStatus
from app.rag.retrieval import ContextItem, RetrievedChunk
from app.services.page_access import hidden_page_source_ids

MAX_SOURCES = 20


async def check_sources(
    session: AsyncSession, workspace_id: uuid.UUID, viewer_id: str, source_ids: Sequence[uuid.UUID]
) -> list[str]:
    """The ids, de-duplicated, if every source exists, is ready and is visible to the viewer."""
    unique = list(dict.fromkeys(source_ids))
    if not unique:
        raise AppError("Pick at least one source.", code="invalid_scope")
    if len(unique) > MAX_SOURCES:
        raise AppError(f"Pick at most {MAX_SOURCES} sources.", code="invalid_scope")
    hidden = set(await hidden_page_source_ids(session, workspace_id, viewer_id))
    rows = (
        await session.execute(
            select(Source.id, Source.status).where(
                Source.workspace_id == workspace_id, Source.id.in_(unique), Source.archived_at.is_(None)
            )
        )
    ).all()
    found = {r.id: r.status for r in rows if r.id not in hidden}
    missing = [str(s) for s in unique if s not in found]
    if missing:
        raise AppError(
            "Some selected sources don't exist.", code="invalid_scope", details={"source_ids": missing}
        )
    if not_ready := [str(s) for s in unique if found[s] != SourceStatus.ready]:
        raise AppError(
            "Some selected sources are still processing or failed.",
            code="sources_not_ready",
            details={"source_ids": not_ready},
        )
    return [str(s) for s in unique]


def _spread(chunks: list[Chunk], budget: int) -> list[Chunk]:
    """Evenly spaced chunks, in order, whose tokens fit the budget."""
    total = sum(c.token_count for c in chunks)
    if total <= budget:
        return chunks
    average = max(1, total // len(chunks))
    want = max(1, budget // average)
    step = len(chunks) / want
    picked = [chunks[int(i * step)] for i in range(want)]
    kept: list[Chunk] = []
    used = 0
    for c in picked:
        if used + c.token_count > budget and kept:
            break
        kept.append(c)
        used += c.token_count
    return kept


async def sample_sources(
    session: AsyncSession, workspace_id: uuid.UUID, source_ids: Sequence[str], *, token_budget: int
) -> list[ContextItem]:
    """Numbered passages from the sources, an equal share of the budget each."""
    ids = [uuid.UUID(s) for s in source_ids]
    sources = {
        s.id: s
        for s in (
            await session.scalars(
                select(Source).where(
                    Source.workspace_id == workspace_id, Source.id.in_(ids), Source.archived_at.is_(None)
                )
            )
        ).all()
    }
    present = [i for i in ids if i in sources]
    if not present:
        return []
    share = token_budget // len(present)
    items: list[ContextItem] = []
    for source_id in present:
        source = sources[source_id]
        chunks = list(
            (
                await session.scalars(
                    select(Chunk).where(Chunk.source_id == source_id).order_by(Chunk.ordinal)
                )
            ).all()
        )
        for c in _spread(chunks, share):
            retrieved = RetrievedChunk(
                chunk_id=c.id,
                source_id=source_id,
                source_title=source.title,
                source_type=source.type,
                ordinal=c.ordinal,
                content=c.content,
                token_count=c.token_count,
                locator=c.locator,
            )
            items.append(
                ContextItem(
                    marker=len(items) + 1,
                    source_id=source_id,
                    source_title=source.title,
                    source_type=source.type,
                    content=c.content,
                    token_count=c.token_count,
                    locator=c.locator,
                    chunk_ids=[c.id],
                    primary=retrieved,
                )
            )
    return items
