"""Hybrid retrieval (docs/RAG.md, "Retrieval").

1. Vector search: top N by cosine distance (pgvector HNSW).
2. Keyword search: top N by ts_rank_cd over the generated `tsv` column.
3. Reciprocal Rank Fusion (k = 60) merges the two rankings.
4. An optional reranker reorders the top candidates.
5. The top chunks that fit the token budget are kept, and adjacent chunks from the same
   source are merged into one context item.

Every query is scoped by workspace_id and only reads ready, non-archived sources.
"""

import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import Select, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Chunk, Source, SourceStatus, SourceType
from app.rag.embedding import Embedder
from app.rag.rerank import Reranker
from app.services.page_access import hidden_page_source_ids

RRF_K = 60


@dataclass(frozen=True)
class RetrievedChunk:
    chunk_id: uuid.UUID
    source_id: uuid.UUID
    source_title: str
    source_type: SourceType
    ordinal: int
    content: str
    token_count: int
    locator: dict[str, Any]
    score: float = 0.0


@dataclass
class ContextItem:
    """One numbered entry in the prompt context; `marker` is the number the model cites."""

    marker: int
    source_id: uuid.UUID
    source_title: str
    source_type: SourceType
    content: str
    token_count: int
    locator: dict[str, Any]
    chunk_ids: list[uuid.UUID] = field(default_factory=list)
    # The best-ranked chunk in a merged item. Citations point at it rather than at the merged
    # range, so the viewer opens the most relevant page.
    primary: RetrievedChunk | None = None

    @property
    def chunk_id(self) -> uuid.UUID:
        return self.primary.chunk_id if self.primary else self.chunk_ids[0]

    @property
    def citation_locator(self) -> dict[str, Any]:
        return self.primary.locator if self.primary else self.locator

    @property
    def citation_content(self) -> str:
        return self.primary.content if self.primary else self.content


@dataclass(frozen=True)
class RetrievalParams:
    candidates: int = 40
    rerank_top_n: int = 20
    max_chunks: int = 8
    token_budget: int = 6000


def reciprocal_rank_fusion(
    rankings: Sequence[Sequence[uuid.UUID]], k: int = RRF_K
) -> list[tuple[uuid.UUID, float]]:
    """Fuse ranked id lists: score(d) = sum over lists of 1 / (k + rank), rank starting at 1."""
    scores: dict[uuid.UUID, float] = {}
    for ranking in rankings:
        for rank, item in enumerate(ranking, start=1):
            scores[item] = scores.get(item, 0.0) + 1.0 / (k + rank)
    return sorted(scores.items(), key=lambda kv: (-kv[1], str(kv[0])))


def _scoped(
    stmt: Select[Any],
    workspace_id: uuid.UUID,
    source_ids: Sequence[uuid.UUID] | None,
    exclude_source_ids: Sequence[uuid.UUID] = (),
) -> Select[Any]:
    stmt = stmt.join(Source, Source.id == Chunk.source_id).where(
        Chunk.workspace_id == workspace_id,
        Source.workspace_id == workspace_id,
        Source.status == SourceStatus.ready,
        Source.archived_at.is_(None),
    )
    if source_ids is not None:
        stmt = stmt.where(Chunk.source_id.in_(list(source_ids)))
    if exclude_source_ids:
        stmt = stmt.where(Chunk.source_id.not_in(list(exclude_source_ids)))
    return stmt


async def vector_search(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    query_vector: list[float],
    *,
    source_ids: Sequence[uuid.UUID] | None = None,
    exclude_source_ids: Sequence[uuid.UUID] = (),
    limit: int = 40,
) -> list[uuid.UUID]:
    # With a workspace filter, a plain HNSW scan can return fewer than `limit` rows; iterative
    # scans (pgvector >= 0.8) keep searching until enough rows pass the filter.
    await session.execute(text("SET LOCAL hnsw.iterative_scan = 'relaxed_order'"))
    distance = Chunk.embedding.cosine_distance(query_vector)
    stmt = (
        _scoped(select(Chunk.id), workspace_id, source_ids, exclude_source_ids)
        .order_by(distance)
        .limit(limit)
    )
    return list((await session.scalars(stmt)).all())


_QUERY_WORD = re.compile(r"[\w'-]+", re.UNICODE)


def keyword_query(question: str) -> str:
    """websearch_to_tsquery input matching any of the question's words.

    websearch_to_tsquery ANDs plain words, which rarely matches a whole natural-language
    question; joining with "or" lets ts_rank_cd rank chunks by how many terms they contain.
    Quoted phrases are kept as phrases.
    """
    phrases = re.findall(r'"([^"]+)"', question)
    rest = re.sub(r'"[^"]*"', " ", question)
    terms = [f'"{p.strip()}"' for p in phrases if p.strip()]
    terms += [w for w in _QUERY_WORD.findall(rest) if w.lower() != "or"]
    return " or ".join(terms)


async def keyword_search(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    question: str,
    *,
    source_ids: Sequence[uuid.UUID] | None = None,
    exclude_source_ids: Sequence[uuid.UUID] = (),
    limit: int = 40,
) -> list[uuid.UUID]:
    query_text = keyword_query(question)
    if not query_text:
        return []
    tsquery = func.websearch_to_tsquery("english", query_text)
    rank = func.ts_rank_cd(Chunk.tsv, tsquery)
    stmt = (
        _scoped(select(Chunk.id), workspace_id, source_ids, exclude_source_ids)
        .where(Chunk.tsv.op("@@")(tsquery))
        .order_by(rank.desc(), Chunk.id)
        .limit(limit)
    )
    return list((await session.scalars(stmt)).all())


async def load_chunks(
    session: AsyncSession, workspace_id: uuid.UUID, ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, RetrievedChunk]:
    if not ids:
        return {}
    rows = await session.execute(
        select(Chunk, Source.title, Source.type)
        .join(Source, Source.id == Chunk.source_id)
        .where(Chunk.workspace_id == workspace_id, Chunk.id.in_(list(ids)))
    )
    return {
        chunk.id: RetrievedChunk(
            chunk_id=chunk.id,
            source_id=chunk.source_id,
            source_title=title,
            source_type=source_type,
            ordinal=chunk.ordinal,
            content=chunk.content,
            token_count=chunk.token_count,
            locator=chunk.locator,
        )
        for chunk, title, source_type in rows.all()
    }


def select_within_budget(
    chunks: Sequence[RetrievedChunk], *, max_chunks: int, token_budget: int
) -> list[RetrievedChunk]:
    """Keep chunks in rank order until `max_chunks` or the token budget is reached."""
    selected: list[RetrievedChunk] = []
    used = 0
    for chunk in chunks:
        if len(selected) >= max_chunks:
            break
        if used + chunk.token_count > token_budget:
            continue
        selected.append(chunk)
        used += chunk.token_count
    return selected


def _merge_locators(a: dict[str, Any], b: dict[str, Any]) -> dict[str, Any]:
    merged = dict(a)
    for key, pick in (("char_start", min), ("start_ms", min), ("char_end", max), ("end_ms", max)):
        values = [v for v in (a.get(key), b.get(key)) if v is not None]
        if values:
            merged[key] = pick(values)
    pages = [p for loc in (a, b) for p in (loc.get("page"), loc.get("page_end")) if p is not None]
    if pages:
        merged["page"] = min(pages)
        if max(pages) != min(pages):
            merged["page_end"] = max(pages)
        else:
            merged.pop("page_end", None)
    return merged


def _join_content(first: RetrievedChunk | ContextItem, second: RetrievedChunk) -> str:
    """Concatenate two neighbouring chunks, dropping the overlap they share."""
    end, start = first.locator.get("char_end"), second.locator.get("char_start")
    if isinstance(end, int) and isinstance(start, int) and end > start:
        return first.content + second.content[end - start :]
    return first.content + "\n\n" + second.content


def merge_adjacent(chunks: Sequence[RetrievedChunk]) -> list[ContextItem]:
    """Number the selected chunks for the prompt, merging neighbours from the same source.

    Items keep the rank of their best chunk; a merged item's text is in document order.
    """
    ordered_sources: list[uuid.UUID] = []
    by_source: dict[uuid.UUID, list[RetrievedChunk]] = {}
    for chunk in chunks:
        if chunk.source_id not in by_source:
            ordered_sources.append(chunk.source_id)
            by_source[chunk.source_id] = []
        by_source[chunk.source_id].append(chunk)

    groups: list[tuple[int, list[RetrievedChunk]]] = []
    rank_of = {c.chunk_id: i for i, c in enumerate(chunks)}
    for source_id in ordered_sources:
        run: list[RetrievedChunk] = []
        for chunk in sorted(by_source[source_id], key=lambda c: c.ordinal):
            if run and chunk.ordinal != run[-1].ordinal + 1:
                groups.append((min(rank_of[c.chunk_id] for c in run), run))
                run = []
            run.append(chunk)
        if run:
            groups.append((min(rank_of[c.chunk_id] for c in run), run))
    groups.sort(key=lambda g: g[0])

    items: list[ContextItem] = []
    for marker, (_, run) in enumerate(groups, start=1):
        first = run[0]
        item = ContextItem(
            marker=marker,
            source_id=first.source_id,
            source_title=first.source_title,
            source_type=first.source_type,
            content=first.content,
            token_count=first.token_count,
            locator=dict(first.locator),
            chunk_ids=[first.chunk_id],
            primary=min(run, key=lambda c: rank_of[c.chunk_id]),
        )
        for nxt in run[1:]:
            item.content = _join_content(item, nxt)
            item.locator = _merge_locators(item.locator, nxt.locator)
            item.token_count += nxt.token_count
            item.chunk_ids.append(nxt.chunk_id)
        items.append(item)
    return items


async def retrieve(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    viewer_id: str,
    query: str,
    embedder: Embedder,
    reranker: Reranker,
    source_ids: Sequence[uuid.UUID] | None = None,
    params: RetrievalParams = RetrievalParams(),
) -> tuple[list[ContextItem], int]:
    """Run the full retrieval pipeline. Returns the context items and the embedding tokens used.

    Passages from pages the viewer can't see (other members' private pages) are left out."""
    if source_ids is not None and not source_ids:
        return [], 0
    hidden = await hidden_page_source_ids(session, workspace_id, viewer_id)
    embedded = await embedder.embed([query])
    vector_ids = await vector_search(
        session,
        workspace_id,
        embedded.vectors[0],
        source_ids=source_ids,
        exclude_source_ids=hidden,
        limit=params.candidates,
    )
    keyword_ids = await keyword_search(
        session,
        workspace_id,
        query,
        source_ids=source_ids,
        exclude_source_ids=hidden,
        limit=params.candidates,
    )
    fused = reciprocal_rank_fusion([vector_ids, keyword_ids])
    loaded = await load_chunks(session, workspace_id, [chunk_id for chunk_id, _ in fused])
    candidates = [loaded[chunk_id] for chunk_id, _ in fused if chunk_id in loaded][: params.rerank_top_n]

    order = await reranker.rerank(query, [c.content for c in candidates], top_n=len(candidates))
    reranked = [candidates[i] for i in order]
    selected = select_within_budget(reranked, max_chunks=params.max_chunks, token_budget=params.token_budget)
    return merge_adjacent(selected), embedded.tokens
