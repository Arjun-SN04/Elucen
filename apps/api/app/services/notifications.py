"""In-app notifications: someone commented on your page, replied in your thread, or mentioned you."""

import uuid
from dataclasses import dataclass

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.db.models import Comment, Notification, Page, UserProfile
from app.services.comments import thread_participants
from app.services.page_access import is_visible

SNIPPET_CHARS = 140


@dataclass(frozen=True)
class NotificationView:
    notification: Notification
    actor: UserProfile | None


def _snippet(text: str) -> str:
    flat = " ".join(text.split())
    return flat[:SNIPPET_CHARS] + ("…" if len(flat) > SNIPPET_CHARS else "")


async def notify_comment(
    session: AsyncSession, page: Page, comment: Comment, *, mentioned: list[str] | None = None
) -> list[Notification]:
    """Notify about a new (or edited) comment. Each person gets at most one notification:
    a mention beats a reply, which beats a comment on a page they created.

    `mentioned` overrides the comment's mentions (for edits: only the newly mentioned)."""
    recipients: dict[str, str] = {}
    if mentioned is None:
        if comment.parent_id is None:
            recipients[page.created_by] = "comment"
        else:
            root = await session.get(Comment, comment.parent_id)
            if root is not None:
                for user_id in await thread_participants(session, root):
                    recipients[user_id] = "reply"
        mentioned = list(comment.mentions)
    for user_id in mentioned:
        recipients[user_id] = "mention"
    recipients.pop(comment.author_id, None)

    created: list[Notification] = []
    for user_id, kind in recipients.items():
        if not await is_visible(session, page, user_id):
            continue
        notification = Notification(
            workspace_id=page.workspace_id,
            user_id=user_id,
            kind=kind,
            actor_id=comment.author_id,
            page_id=page.id,
            comment_id=comment.id,
            data={
                "page_title": page.title or "Untitled",
                "snippet": _snippet(comment.body),
                "thread_id": str(comment.parent_id or comment.id),
            },
        )
        session.add(notification)
        created.append(notification)
    await session.flush()
    return created


async def list_notifications(
    session: AsyncSession, workspace_id: uuid.UUID, user_id: str, *, unread_only: bool, limit: int
) -> list[NotificationView]:
    stmt = select(Notification).where(
        Notification.workspace_id == workspace_id, Notification.user_id == user_id
    )
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    rows = list((await session.scalars(stmt.order_by(Notification.created_at.desc()).limit(limit))).all())
    actor_ids = {n.actor_id for n in rows if n.actor_id}
    actors = (
        {
            p.id: p
            for p in (await session.scalars(select(UserProfile).where(UserProfile.id.in_(actor_ids)))).all()
        }
        if actor_ids
        else {}
    )
    return [NotificationView(n, actors.get(n.actor_id or "")) for n in rows]


async def unread_count(session: AsyncSession, workspace_id: uuid.UUID, user_id: str) -> int:
    count = await session.scalar(
        select(func.count()).where(
            Notification.workspace_id == workspace_id,
            Notification.user_id == user_id,
            Notification.read_at.is_(None),
        )
    )
    return int(count or 0)


async def mark_read(
    session: AsyncSession, workspace_id: uuid.UUID, user_id: str, ids: list[uuid.UUID] | None
) -> None:
    """Mark these notifications read (all of the caller's in this workspace when ids is None)."""
    stmt = (
        update(Notification)
        .where(
            Notification.workspace_id == workspace_id,
            Notification.user_id == user_id,
            Notification.read_at.is_(None),
        )
        .values(read_at=utcnow())
    )
    if ids is not None:
        stmt = stmt.where(Notification.id.in_(ids))
    await session.execute(stmt)
