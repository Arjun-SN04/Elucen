"""Comments on pages: threads anchored to text (or to the whole page), replies, @mentions and
resolving. Creating a comment notifies the people involved (see app.services.notifications)."""

import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, Forbidden, NotFound
from app.db.base import utcnow
from app.db.models import Comment, Page, Role, UserProfile, WorkspaceMember
from app.services.page_access import is_visible


@dataclass(frozen=True)
class CommentView:
    comment: Comment
    author: UserProfile | None


async def _views(session: AsyncSession, comments: list[Comment]) -> list[CommentView]:
    ids = {c.author_id for c in comments}
    profiles = (
        {p.id: p for p in (await session.scalars(select(UserProfile).where(UserProfile.id.in_(ids)))).all()}
        if ids
        else {}
    )
    return [CommentView(c, profiles.get(c.author_id)) for c in comments]


async def list_comments(session: AsyncSession, page: Page) -> list[CommentView]:
    """Every comment on the page, oldest first (the client groups replies under their thread)."""
    rows = await session.scalars(
        select(Comment).where(Comment.page_id == page.id).order_by(Comment.created_at, Comment.id)
    )
    return await _views(session, list(rows.all()))


async def get_comment(session: AsyncSession, page: Page, comment_id: uuid.UUID) -> Comment:
    comment = await session.scalar(
        select(Comment).where(Comment.id == comment_id, Comment.page_id == page.id)
    )
    if comment is None:
        raise NotFound("Comment not found.")
    return comment


async def valid_mentions(session: AsyncSession, page: Page, user_ids: list[str], author_id: str) -> list[str]:
    """The mentioned members who can see the page, without the author or duplicates."""
    wanted = [u for u in dict.fromkeys(user_ids) if u != author_id][:20]
    if not wanted:
        return []
    members = set(
        (
            await session.scalars(
                select(WorkspaceMember.user_id).where(
                    WorkspaceMember.workspace_id == page.workspace_id, WorkspaceMember.user_id.in_(wanted)
                )
            )
        ).all()
    )
    return [u for u in wanted if u in members and await is_visible(session, page, u)]


async def create_comment(
    session: AsyncSession,
    page: Page,
    *,
    author_id: str,
    role: Role,
    body: str,
    parent_id: uuid.UUID | None,
    anchor: str | None,
    quote: str | None,
    mentions: list[str],
) -> Comment:
    parent: Comment | None = None
    if parent_id is not None:
        parent = await get_comment(session, page, parent_id)
        if parent.parent_id is not None:
            raise AppError("Reply to the first comment of a thread.", code="invalid_parent")
        anchor, quote = None, None
    elif anchor is not None and not role.at_least(Role.editor):
        # Anchoring marks the text in the page, which needs edit access.
        raise Forbidden("Viewers can comment on the whole page, not on text.")
    comment = Comment(
        workspace_id=page.workspace_id,
        page_id=page.id,
        parent_id=parent.id if parent else None,
        anchor=anchor,
        quote=(quote or None) and quote[:500],
        author_id=author_id,
        body=body,
        mentions=await valid_mentions(session, page, mentions, author_id),
    )
    session.add(comment)
    if parent is not None and parent.resolved_at is not None:
        # A new reply reopens a resolved thread.
        parent.resolved_at = None
        parent.resolved_by = None
    await session.flush()
    return comment


async def edit_comment(
    session: AsyncSession, page: Page, comment: Comment, user_id: str, body: str, mentions: list[str]
) -> tuple[Comment, list[str]]:
    """Change your own comment. Returns it and the members newly mentioned."""
    if comment.author_id != user_id:
        raise Forbidden("You can only edit your own comments.")
    before = set(comment.mentions)
    comment.body = body
    comment.mentions = await valid_mentions(session, page, mentions, user_id)
    comment.edited_at = utcnow()
    await session.flush()
    return comment, [u for u in comment.mentions if u not in before]


async def delete_comment(session: AsyncSession, comment: Comment, user_id: str, role: Role) -> None:
    """Your own comment, or anyone's for admins. Deleting a thread's first comment deletes the thread."""
    if comment.author_id != user_id and not role.at_least(Role.admin):
        raise Forbidden("You can only delete your own comments.")
    await session.delete(comment)
    await session.flush()


async def set_resolved(session: AsyncSession, comment: Comment, user_id: str, resolved: bool) -> Comment:
    if comment.parent_id is not None:
        raise AppError("Resolve the thread from its first comment.", code="not_a_thread")
    comment.resolved_at = utcnow() if resolved else None
    comment.resolved_by = user_id if resolved else None
    await session.flush()
    return comment


async def thread_participants(session: AsyncSession, root: Comment) -> list[str]:
    """Everyone who wrote in the thread, first comment's author first."""
    rows = await session.scalars(
        select(Comment.author_id)
        .where((Comment.id == root.id) | (Comment.parent_id == root.id))
        .order_by(Comment.created_at)
    )
    return list(dict.fromkeys(rows.all()))
