"""Who can see which pages.

Pages are visible to every workspace member unless they're private: a private page, and every
page under it, is visible only to the member who created it. (Public pages are visible to
members as usual, plus anyone with the share link, read-only.)
"""

import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Page, Source, SourceType

PRIVATE = "private"
WORKSPACE = "workspace"
PUBLIC = "public"
VISIBILITIES = (PRIVATE, WORKSPACE, PUBLIC)


def hidden_from(page: Page, viewer_id: str) -> bool:
    """True when this page itself (not counting its ancestors) is private to someone else."""
    return page.visibility == PRIVATE and page.created_by != viewer_id


async def hidden_page_ids(session: AsyncSession, workspace_id: uuid.UUID, viewer_id: str) -> set[uuid.UUID]:
    """Other members' private pages and everything under them, trash included."""
    roots = select(Page.id).where(
        Page.workspace_id == workspace_id, Page.visibility == PRIVATE, Page.created_by != viewer_id
    )
    tree = roots.cte("hidden_pages", recursive=True)
    tree = tree.union_all(select(Page.id).join(tree, Page.parent_id == tree.c.id))
    return set((await session.scalars(select(tree.c.id))).all())


async def hidden_page_source_ids(
    session: AsyncSession, workspace_id: uuid.UUID, viewer_id: str
) -> list[uuid.UUID]:
    """The hidden index sources (chat passages) of the pages the viewer can't see."""
    hidden = await hidden_page_ids(session, workspace_id, viewer_id)
    if not hidden:
        return []
    rows = await session.scalars(
        select(Source.id).where(
            Source.workspace_id == workspace_id,
            Source.type == SourceType.page,
            Source.uri.in_([str(i) for i in hidden]),
        )
    )
    return list(rows.all())


async def is_visible(session: AsyncSession, page: Page, viewer_id: str) -> bool:
    """Whether the viewer can see the page: neither it nor an ancestor is private to someone else."""
    node: Page | None = page
    for _ in range(64):
        if node is None:
            return True
        if hidden_from(node, viewer_id):
            return False
        if node.parent_id is None:
            return True
        node = await session.get(Page, node.parent_id)
    return True


def without_hidden(pages: Iterable[Page], hidden: set[uuid.UUID]) -> list[Page]:
    return [p for p in pages if p.id not in hidden]
