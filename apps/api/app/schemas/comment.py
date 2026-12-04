import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints

from app.schemas.common import ApiModel
from app.services.comments import CommentView
from app.services.notifications import NotificationView

CommentBody = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
Anchor = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{6,64}$")]


class Person(ApiModel):
    id: str
    name: str | None
    email: str | None
    image: str | None


class CommentOut(ApiModel):
    id: uuid.UUID
    page_id: uuid.UUID
    parent_id: uuid.UUID | None
    anchor: str | None
    quote: str | None
    author: Person
    body: str
    mentions: list[str]
    created_at: datetime
    edited_at: datetime | None
    resolved_at: datetime | None
    resolved_by: str | None

    @classmethod
    def build(cls, view: CommentView) -> "CommentOut":
        c, a = view.comment, view.author
        return cls(
            id=c.id,
            page_id=c.page_id,
            parent_id=c.parent_id,
            anchor=c.anchor,
            quote=c.quote,
            author=Person(
                id=c.author_id,
                name=a.name if a else None,
                email=a.email if a else None,
                image=a.image if a else None,
            ),
            body=c.body,
            mentions=list(c.mentions),
            created_at=c.created_at,
            edited_at=c.edited_at,
            resolved_at=c.resolved_at,
            resolved_by=c.resolved_by,
        )


class CommentCreate(ApiModel):
    body: CommentBody
    # Reply to this thread (its first comment).
    parent_id: uuid.UUID | None = None
    # The id of the comment mark around the commented text (new threads only).
    anchor: Anchor | None = None
    quote: Annotated[str, StringConstraints(max_length=2000)] | None = None
    mentions: list[str] = Field(default_factory=list, max_length=20)


class CommentUpdate(ApiModel):
    body: CommentBody
    mentions: list[str] = Field(default_factory=list, max_length=20)


class CommentResolve(ApiModel):
    resolved: bool


class NotificationOut(ApiModel):
    id: uuid.UUID
    kind: Literal["comment", "reply", "mention"]
    actor: Person | None
    page_id: uuid.UUID | None
    comment_id: uuid.UUID | None
    data: dict[str, Any]
    read_at: datetime | None
    created_at: datetime

    @classmethod
    def build(cls, view: NotificationView) -> "NotificationOut":
        n, a = view.notification, view.actor
        actor = (
            Person(
                id=n.actor_id,
                name=a.name if a else None,
                email=a.email if a else None,
                image=a.image if a else None,
            )
            if n.actor_id
            else None
        )
        return cls(
            id=n.id,
            kind=n.kind,
            actor=actor,
            page_id=n.page_id,
            comment_id=n.comment_id,
            data=n.data,
            read_at=n.read_at,
            created_at=n.created_at,
        )


class UnreadCount(ApiModel):
    unread: int


class MarkRead(ApiModel):
    # Leave out to mark every notification in the workspace read.
    ids: list[uuid.UUID] | None = Field(default=None, max_length=200)
