"""Pages: the tree, content, versions, trash, backlinks and favorites.

Each page with content gets a hidden `Source` of type `page` so chat can retrieve and cite it;
saving re-queues that source for indexing (ingestion skips re-embedding when nothing changed).
"""

import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, Forbidden, NotFound
from app.db.base import utcnow
from app.db.models import (
    Chunk,
    Favorite,
    Page,
    PageContent,
    PageLink,
    PageVersion,
    Source,
    SourceStatus,
    SourceType,
)
from app.services.ordering import key_between
from app.services.page_access import (
    PRIVATE,
    PUBLIC,
    VISIBILITIES,
    hidden_page_ids,
    is_visible,
    without_hidden,
)
from app.services.page_text import linked_page_ids, plain_text

# A new automatic version is kept when the last one is older than this.
AUTO_VERSION_EVERY = timedelta(minutes=10)
MAX_DOC_BYTES = 2_000_000
EMPTY_DOC: dict[str, Any] = {"type": "doc", "content": [{"type": "paragraph"}]}


@dataclass(frozen=True)
class PageDetail:
    page: Page
    doc: dict[str, Any]
    ancestors: list[Page]
    backlinks: list[Page]
    content_updated_at: Any


# ---------------------------------------------------------------------------- tree


async def list_pages(session: AsyncSession, workspace_id: uuid.UUID, viewer_id: str) -> list[Page]:
    """Every page the viewer can see outside the trash, in sibling order (the client builds the tree)."""
    rows = await session.scalars(
        select(Page)
        .where(Page.workspace_id == workspace_id, Page.archived_at.is_(None), Page.kind != "database_row")
        .order_by(Page.parent_id.nulls_first(), Page.position, Page.id)
    )
    return without_hidden(rows.all(), await hidden_page_ids(session, workspace_id, viewer_id))


async def get_page(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    page_id: uuid.UUID,
    *,
    viewer_id: str,
    archived: bool = False,
) -> Page:
    """A page the viewer can see. Other members' private pages are "not found", like missing ones."""
    page = await session.scalar(select(Page).where(Page.id == page_id, Page.workspace_id == workspace_id))
    if page is None or (page.archived_at is not None and not archived):
        raise NotFound("Page not found.")
    if not await is_visible(session, page, viewer_id):
        raise NotFound("Page not found.")
    return page


async def _last_sibling_position(
    session: AsyncSession, workspace_id: uuid.UUID, parent_id: uuid.UUID | None
) -> str | None:
    return await session.scalar(
        select(func.max(Page.position)).where(
            Page.workspace_id == workspace_id,
            Page.parent_id.is_(None) if parent_id is None else Page.parent_id == parent_id,
            Page.archived_at.is_(None),
        )
    )


async def create_page(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: str,
    *,
    parent_id: uuid.UUID | None,
    title: str,
    icon: str | None,
    doc: dict[str, Any] | None,
) -> Page:
    if parent_id is not None:
        parent = await get_page(session, workspace_id, parent_id, viewer_id=user_id)
        if parent.kind == "database":
            raise AppError("Add pages to a database as rows, from the database.", code="invalid_parent")
    position = key_between(await _last_sibling_position(session, workspace_id, parent_id), None)
    page = Page(
        workspace_id=workspace_id,
        parent_id=parent_id,
        title=title,
        icon=icon,
        position=position,
        created_by=user_id,
        updated_by=user_id,
    )
    session.add(page)
    await session.flush()
    body = doc or EMPTY_DOC
    session.add(PageContent(page_id=page.id, doc_json=body, plain_text=plain_text(body), updated_by=user_id))
    await session.flush()
    return page


async def update_page(
    session: AsyncSession,
    page: Page,
    user_id: str,
    *,
    title: str | None,
    icon: str | None,
    cover: str | None,
    clear_icon: bool,
    clear_cover: bool,
) -> Page:
    if title is not None:
        page.title = title
    if icon is not None or clear_icon:
        page.icon = icon
    if cover is not None or clear_cover:
        page.cover = cover
    page.updated_by = user_id
    page.updated_at = utcnow()
    await session.flush()
    return page


async def _descendant_ids(session: AsyncSession, page_id: uuid.UUID) -> list[uuid.UUID]:
    tree = select(Page.id).where(Page.id == page_id).cte("tree", recursive=True)
    tree = tree.union_all(select(Page.id).join(tree, Page.parent_id == tree.c.id))
    return list((await session.scalars(select(tree.c.id))).all())


async def move_page(
    session: AsyncSession,
    page: Page,
    *,
    viewer_id: str,
    parent_id: uuid.UUID | None,
    before_id: uuid.UUID | None,
    after_id: uuid.UUID | None,
) -> Page:
    """Move under `parent_id` (None = top level), between the siblings `after_id` (above) and
    `before_id` (below). With neither, the page goes last."""
    if page.kind == "database_row" and parent_id != page.parent_id:
        raise AppError("A database row stays in its database.", code="invalid_move")
    if parent_id is not None:
        if parent_id in await _descendant_ids(session, page.id):
            raise AppError("A page can't be moved inside itself.", code="invalid_move")
        parent = await get_page(session, page.workspace_id, parent_id, viewer_id=viewer_id)
        if parent.kind == "database" and page.kind != "database_row":
            raise AppError("Only rows go inside a database.", code="invalid_move")

    async def sibling_position(sibling_id: uuid.UUID | None) -> str | None:
        if sibling_id is None:
            return None
        sibling = await get_page(session, page.workspace_id, sibling_id, viewer_id=viewer_id)
        if sibling.parent_id != parent_id or sibling.id == page.id:
            raise AppError("Neighbouring pages must share the new parent.", code="invalid_move")
        return sibling.position

    above = await sibling_position(after_id)
    below = await sibling_position(before_id)
    if above is None and below is None:
        above = await _last_sibling_position(session, page.workspace_id, parent_id)
        if above == page.position and page.parent_id == parent_id:
            return page
    try:
        page.position = key_between(above, below)
    except ValueError as exc:
        raise AppError("Those pages aren't next to each other.", code="invalid_move") from exc
    page.parent_id = parent_id
    await session.flush()
    return page


async def ancestors(session: AsyncSession, page: Page) -> list[Page]:
    chain: list[Page] = []
    parent_id = page.parent_id
    while parent_id is not None and len(chain) < 50:
        parent = await session.get(Page, parent_id)
        if parent is None:
            break
        chain.append(parent)
        parent_id = parent.parent_id
    return list(reversed(chain))


# ---------------------------------------------------------------------------- content


async def get_detail(session: AsyncSession, page: Page, viewer_id: str) -> PageDetail:
    content = await session.get(PageContent, page.id)
    hidden = await hidden_page_ids(session, page.workspace_id, viewer_id)
    backlinks = (
        await session.scalars(
            select(Page)
            .join(PageLink, PageLink.from_page_id == Page.id)
            .where(PageLink.to_page_id == page.id, Page.archived_at.is_(None))
            .order_by(Page.title)
        )
    ).all()
    return PageDetail(
        page=page,
        doc=content.doc_json if content and content.doc_json else EMPTY_DOC,
        ancestors=await ancestors(session, page),
        backlinks=without_hidden(backlinks, hidden),
        content_updated_at=content.updated_at if content else page.updated_at,
    )


async def _snapshot(
    session: AsyncSession, page: Page, doc: dict[str, Any], user_id: str, reason: str
) -> PageVersion:
    version = PageVersion(
        page_id=page.id,
        workspace_id=page.workspace_id,
        title=page.title,
        doc_json=doc,
        reason=reason,
        created_by=user_id,
    )
    session.add(version)
    await session.flush()
    return version


async def save_content(
    session: AsyncSession,
    page: Page,
    user_id: str,
    doc: dict[str, Any],
    *,
    yjs_state: bytes | None = None,
) -> PageContent:
    """Replace the page body. Keeps an automatic version every few minutes of editing and
    updates backlinks.

    `yjs_state` is the collaborative document matching `doc`, from the collab server. A save
    without it (the REST endpoint, version restores) drops the stored collaborative state, so
    the collab server starts again from `doc`."""
    if doc.get("type") != "doc":
        raise AppError("That isn't a page document.", code="invalid_document")
    content = await session.get(PageContent, page.id, with_for_update=True)
    if content is None:
        content = PageContent(page_id=page.id)
        session.add(content)
    last_version_at = await session.scalar(
        select(func.max(PageVersion.created_at)).where(PageVersion.page_id == page.id)
    )
    changed = content.doc_json != doc
    if (
        changed
        and content.doc_json
        and (last_version_at is None or utcnow() - last_version_at > AUTO_VERSION_EVERY)
    ):
        # Keep the state before this burst of edits.
        await _snapshot(session, page, content.doc_json, user_id, "auto")
    content.doc_json = doc
    content.yjs_state = yjs_state
    content.plain_text = plain_text(doc)
    content.updated_by = user_id
    content.updated_at = utcnow()
    page.updated_by = user_id
    page.updated_at = utcnow()

    targets = linked_page_ids(doc) - {page.id}
    valid = set(
        (
            await session.scalars(
                select(Page.id).where(Page.workspace_id == page.workspace_id, Page.id.in_(targets))
            )
        ).all()
    )
    await session.execute(delete(PageLink).where(PageLink.from_page_id == page.id))
    session.add_all(
        PageLink(from_page_id=page.id, to_page_id=t, workspace_id=page.workspace_id) for t in valid
    )
    await session.flush()
    return content


# ---------------------------------------------------------------------------- versions


async def list_versions(session: AsyncSession, page: Page) -> list[PageVersion]:
    return list(
        (
            await session.scalars(
                select(PageVersion)
                .where(PageVersion.page_id == page.id)
                .order_by(PageVersion.created_at.desc())
                .limit(100)
            )
        ).all()
    )


async def get_version(session: AsyncSession, page: Page, version_id: uuid.UUID) -> PageVersion:
    version = await session.scalar(
        select(PageVersion).where(PageVersion.id == version_id, PageVersion.page_id == page.id)
    )
    if version is None:
        raise NotFound("Version not found.")
    return version


async def save_version(
    session: AsyncSession, page: Page, user_id: str, reason: str = "manual"
) -> PageVersion:
    content = await session.get(PageContent, page.id)
    return await _snapshot(session, page, content.doc_json if content else EMPTY_DOC, user_id, reason)


async def restore_version(
    session: AsyncSession, page: Page, user_id: str, version: PageVersion
) -> PageContent:
    """Bring back an old version. The current state is kept as a version first."""
    await save_version(session, page, user_id, "restore")
    page.title = version.title
    return await save_content(session, page, user_id, version.doc_json)


# ---------------------------------------------------------------------------- trash


async def archive_page(session: AsyncSession, page: Page) -> list[uuid.UUID]:
    """Move a page and everything under it to the trash. Returns the ids archived."""
    ids = await _descendant_ids(session, page.id)
    now = utcnow()
    await session.execute(
        update(Page).where(Page.id.in_(ids), Page.archived_at.is_(None)).values(archived_at=now)
    )
    await _drop_index(session, page.workspace_id, ids)
    await session.flush()
    return ids


async def list_trash(session: AsyncSession, workspace_id: uuid.UUID, viewer_id: str) -> list[Page]:
    """Pages deleted directly (not those that went with a deleted parent), newest first."""
    rows = await session.scalars(
        select(Page)
        .where(Page.workspace_id == workspace_id, Page.archived_at.is_not(None))
        .order_by(Page.archived_at.desc())
    )
    pages = without_hidden(rows.all(), await hidden_page_ids(session, workspace_id, viewer_id))
    by_id = {p.id: p for p in pages}
    return [p for p in pages if p.parent_id not in by_id or by_id[p.parent_id].archived_at != p.archived_at]


async def restore_page(session: AsyncSession, page: Page) -> list[uuid.UUID]:
    """Bring a page (and what was deleted with it) back. If its parent is still in the trash,
    it comes back at the top level."""
    if page.archived_at is None:
        return []
    when = page.archived_at
    ids = await _descendant_ids(session, page.id)
    await session.execute(
        update(Page).where(Page.id.in_(ids), Page.archived_at == when).values(archived_at=None)
    )
    if page.parent_id is not None:
        parent = await session.get(Page, page.parent_id)
        if parent is None or parent.archived_at is not None:
            page.parent_id = None
            page.position = key_between(await _last_sibling_position(session, page.workspace_id, None), None)
    await session.flush()
    await session.refresh(page)
    return ids


async def delete_forever(session: AsyncSession, page: Page) -> None:
    if page.archived_at is None:
        raise AppError("Move the page to the trash first.", code="not_in_trash")
    ids = await _descendant_ids(session, page.id)
    await _drop_index(session, page.workspace_id, ids, delete_sources=True)
    await session.execute(delete(Favorite).where(Favorite.target_type == "page", Favorite.target_id.in_(ids)))
    await session.delete(page)
    await session.flush()


# ---------------------------------------------------------------------------- sharing


async def set_visibility(session: AsyncSession, page: Page, user_id: str, visibility: str) -> Page:
    """private: only the creator; workspace: every member; public: members plus anyone with the
    link (read-only). Only the creator can make a page private. Leaving public ends the link."""
    if visibility not in VISIBILITIES:
        raise AppError("Unknown visibility.", code="invalid_visibility")
    if visibility == PRIVATE and page.created_by != user_id:
        raise Forbidden("Only the person who created this page can make it private.", code="not_page_creator")
    page.visibility = visibility
    if visibility == PUBLIC:
        page.share_token = page.share_token or secrets.token_urlsafe(24)
    else:
        page.share_token = None
    await session.flush()
    return page


async def rotate_share_link(session: AsyncSession, page: Page) -> Page:
    """A new public link; the old one stops working."""
    if page.visibility != PUBLIC:
        raise AppError("The page isn't shared publicly.", code="not_public")
    page.share_token = secrets.token_urlsafe(24)
    await session.flush()
    return page


async def get_public_page(session: AsyncSession, token: str) -> tuple[Page, dict[str, Any]]:
    """A page shared by link, with its document. Anything else is "not found"."""
    page = await session.scalar(
        select(Page).where(Page.share_token == token, Page.visibility == PUBLIC, Page.archived_at.is_(None))
    )
    if page is None or not token:
        raise NotFound("This link doesn't work any more. Ask the owner for a new one.")
    content = await session.get(PageContent, page.id)
    return page, (content.doc_json if content and content.doc_json else EMPTY_DOC)


# ---------------------------------------------------------------------------- favorites


async def list_favorites(session: AsyncSession, workspace_id: uuid.UUID, user_id: str) -> list[Favorite]:
    favorites = (
        await session.scalars(
            select(Favorite)
            .where(Favorite.workspace_id == workspace_id, Favorite.user_id == user_id)
            .order_by(Favorite.created_at)
        )
    ).all()
    # A favourite page that has since been made private by someone else is left out.
    hidden = await hidden_page_ids(session, workspace_id, user_id)
    return [f for f in favorites if not (f.target_type == "page" and f.target_id in hidden)]


async def set_favorite(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: str,
    target_type: str,
    target_id: uuid.UUID,
    on: bool,
) -> None:
    if on:
        if target_type == "page":
            await get_page(session, workspace_id, target_id, viewer_id=user_id, archived=True)
        elif (
            await session.scalar(
                select(Source.id).where(Source.id == target_id, Source.workspace_id == workspace_id)
            )
            is None
        ):
            raise NotFound("Not found.")
        if await session.get(Favorite, (workspace_id, user_id, target_type, target_id)) is None:
            session.add(
                Favorite(
                    workspace_id=workspace_id, user_id=user_id, target_type=target_type, target_id=target_id
                )
            )
    else:
        await session.execute(
            delete(Favorite).where(
                Favorite.workspace_id == workspace_id,
                Favorite.user_id == user_id,
                Favorite.target_type == target_type,
                Favorite.target_id == target_id,
            )
        )
    await session.flush()


# ---------------------------------------------------------------------------- indexing for chat


async def page_source(session: AsyncSession, page: Page) -> tuple[Source, bool]:
    """The hidden source that holds a page's passages, created on first use (and whether it
    was just created)."""
    source = await session.scalar(
        select(Source).where(
            Source.workspace_id == page.workspace_id,
            Source.type == SourceType.page,
            Source.uri == str(page.id),
        )
    )
    if source is None:
        source = Source(
            workspace_id=page.workspace_id,
            type=SourceType.page,
            uri=str(page.id),
            title=page.title or "Untitled",
            created_by=page.created_by,
            metadata_={"page_id": str(page.id), "title_locked": True},
        )
        session.add(source)
        await session.flush()
        return source, True
    return source, False


async def queue_index(session: AsyncSession, page: Page) -> Source | None:
    """Mark the page's source for re-indexing (its old passages keep answering meanwhile).
    Returns the source to enqueue, or None when it's already queued."""
    source, created = await page_source(session, page)
    source.title = page.title or "Untitled"
    source.archived_at = None
    if not created and source.status in (SourceStatus.pending, SourceStatus.processing):
        await session.flush()
        return None
    source.status = SourceStatus.pending
    source.progress = 0
    source.error = None
    await session.flush()
    return source


async def _drop_index(
    session: AsyncSession, workspace_id: uuid.UUID, page_ids: list[uuid.UUID], *, delete_sources: bool = False
) -> None:
    uris = [str(i) for i in page_ids]
    source_ids = list(
        (
            await session.scalars(
                select(Source.id).where(
                    Source.workspace_id == workspace_id, Source.type == SourceType.page, Source.uri.in_(uris)
                )
            )
        ).all()
    )
    if not source_ids:
        return
    await session.execute(delete(Chunk).where(Chunk.source_id.in_(source_ids)))
    if delete_sources:
        await session.execute(delete(Source).where(Source.id.in_(source_ids)))
    else:
        await session.execute(
            update(Source)
            .where(Source.id.in_(source_ids))
            .values(archived_at=utcnow(), chunk_count=0, content_hash=None, status=SourceStatus.ready)
        )
