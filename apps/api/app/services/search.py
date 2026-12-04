"""Workspace search for the Ctrl/Cmd+K palette: pages (title and text), sources, passages inside
sources (full-text, no embedding call, so it's instant), and the caller's conversations."""

import re
import uuid
from dataclasses import dataclass, field

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Chunk, Conversation, Page, PageContent, Source, SourceType
from app.services.page_access import hidden_page_ids

SNIPPET_CHARS = 160


@dataclass
class SearchResults:
    pages: list[dict[str, object]] = field(default_factory=list)
    sources: list[dict[str, object]] = field(default_factory=list)
    passages: list[dict[str, object]] = field(default_factory=list)
    conversations: list[dict[str, object]] = field(default_factory=list)


def _like(q: str) -> str:
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def snippet(text: str, query: str, size: int = SNIPPET_CHARS) -> str:
    """A short excerpt of `text` around the first query word it contains."""
    flat = " ".join(text.split())
    if not flat:
        return ""
    lower = flat.lower()
    hit = -1
    for word in [query.strip(), *re.findall(r"\w{3,}", query)]:
        if word and (hit := lower.find(word.lower())) >= 0:
            break
    if hit < 0:
        return flat[:size] + ("…" if len(flat) > size else "")
    start = max(0, hit - size // 3)
    end = min(len(flat), start + size)
    return ("…" if start else "") + flat[start:end].strip() + ("…" if end < len(flat) else "")


async def search(
    session: AsyncSession, workspace_id: uuid.UUID, user_id: str, q: str, *, limit: int = 6
) -> SearchResults:
    q = q.strip()[:200]
    results = SearchResults()
    if not q:
        return results
    like = _like(q)
    hidden = await hidden_page_ids(session, workspace_id, user_id)

    rows = await session.execute(
        select(Page.id, Page.title, Page.icon, PageContent.plain_text)
        .outerjoin(PageContent, PageContent.page_id == Page.id)
        .where(
            Page.workspace_id == workspace_id,
            Page.archived_at.is_(None),
            *([Page.id.not_in(hidden)] if hidden else []),
            or_(Page.title.ilike(like, escape="\\"), PageContent.plain_text.ilike(like, escape="\\")),
        )
        # Title matches first, then most recently edited.
        .order_by(Page.title.ilike(like, escape="\\").desc(), Page.updated_at.desc())
        .limit(limit)
    )
    results.pages = [
        {"id": pid, "title": title, "icon": icon, "snippet": snippet(text or "", q) if text else ""}
        for pid, title, icon, text in rows.all()
    ]

    sources = await session.execute(
        select(Source.id, Source.title, Source.type)
        .where(
            Source.workspace_id == workspace_id,
            Source.archived_at.is_(None),
            Source.type != SourceType.page,
            Source.title.ilike(like, escape="\\"),
        )
        .order_by(Source.id.desc())
        .limit(limit)
    )
    results.sources = [{"id": sid, "title": title, "type": t.value} for sid, title, t in sources.all()]

    tsquery = func.websearch_to_tsquery("english", q)
    passages = await session.execute(
        select(Chunk.id, Chunk.source_id, Chunk.content, Chunk.locator, Source.title, Source.type)
        .join(Source, Source.id == Chunk.source_id)
        .where(
            Chunk.workspace_id == workspace_id,
            Source.archived_at.is_(None),
            Source.type != SourceType.page,
            Chunk.tsv.op("@@")(tsquery),
        )
        .order_by(func.ts_rank_cd(Chunk.tsv, tsquery).desc(), Chunk.id)
        .limit(limit)
    )
    results.passages = [
        {
            "chunk_id": cid,
            "source_id": sid,
            "source_title": title,
            "source_type": t.value,
            "locator": locator or {},
            "snippet": snippet(content, q),
        }
        for cid, sid, content, locator, title, t in passages.all()
    ]

    conversations = await session.execute(
        select(Conversation.id, Conversation.title)
        .where(
            Conversation.workspace_id == workspace_id,
            Conversation.created_by == user_id,
            Conversation.title.ilike(like, escape="\\"),
        )
        .order_by(Conversation.updated_at.desc())
        .limit(limit)
    )
    results.conversations = [{"id": cid, "title": title} for cid, title in conversations.all()]
    return results
