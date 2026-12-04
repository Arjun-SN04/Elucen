import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey, utcnow


class Comment(UUIDPrimaryKey, Timestamps, Base):
    """A comment on a page. A thread is a root comment (parent_id None) and its replies.

    `anchor` ties a thread to text in the page: the editor wraps the commented text in a
    comment mark carrying the same id. Threads without an anchor are page-level comments.
    """

    __tablename__ = "comments"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    page_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    parent_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("comments.id", ondelete="CASCADE"))
    anchor: Mapped[str | None] = mapped_column(String(64))
    # The text that was selected when the thread started (shown if the text is later deleted).
    quote: Mapped[str | None] = mapped_column(Text)
    author_id: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)
    # User ids @mentioned in the body.
    mentions: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    edited_at: Mapped[datetime | None]
    # Set on the root comment when the thread is resolved.
    resolved_at: Mapped[datetime | None]
    resolved_by: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        Index("ix_comments_page_created", "page_id", "created_at"),
        Index("ix_comments_parent_id", "parent_id"),
    )


class Notification(UUIDPrimaryKey, Base):
    """An in-app notification for one user."""

    __tablename__ = "notifications"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    user_id: Mapped[str] = mapped_column(Text)
    # comment (new thread on a page you created) | reply | mention | page_shared
    kind: Mapped[str] = mapped_column(String(30))
    actor_id: Mapped[str | None] = mapped_column(Text)
    page_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    comment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("comments.id", ondelete="CASCADE"))
    # Small display data captured at the time (e.g. a snippet of the comment).
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    read_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())

    __table_args__ = (Index("ix_notifications_user_created", "user_id", "created_at"),)
