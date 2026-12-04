import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import ForeignKey, Index, LargeBinary, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey, utcnow


class Page(UUIDPrimaryKey, Timestamps, Base):
    """A Notion-style page. Pages nest through `parent_id`; siblings are ordered by `position`,
    a fractional index string (see app.services.ordering)."""

    __tablename__ = "pages"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    parent_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(500), default="", server_default="")
    icon: Mapped[str | None] = mapped_column(String(64))
    # "gradient:<name>" for a preset, or "asset:<storage key>" for an uploaded image.
    cover: Mapped[str | None] = mapped_column(String(600))
    position: Mapped[str] = mapped_column(String(128))
    kind: Mapped[str] = mapped_column(String(20), default="page", server_default="page")
    created_by: Mapped[str] = mapped_column(Text)
    updated_by: Mapped[str | None] = mapped_column(Text)
    # In the trash when set. Archived pages hide their descendants too.
    archived_at: Mapped[datetime | None]
    # private (only the creator) | workspace (every member) | public (members, plus anyone
    # with the share link, read-only). A private page hides its sub-pages from others too.
    visibility: Mapped[str] = mapped_column(String(20), default="workspace", server_default="workspace")
    # The secret in the public link; set while the page is public.
    share_token: Mapped[str | None] = mapped_column(String(64), unique=True)

    __table_args__ = (Index("ix_pages_workspace_parent_position", "workspace_id", "parent_id", "position"),)


class PageContent(Base):
    """The page body: the editor's JSON document, and its plain text for search and indexing."""

    __tablename__ = "page_content"

    page_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True)
    doc_json: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    plain_text: Mapped[str] = mapped_column(Text, default="", server_default="")
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now(), onupdate=utcnow)
    updated_by: Mapped[str | None] = mapped_column(Text)
    # The collaborative (Yjs) document, saved by the collab server. doc_json is kept in step
    # with it, for search, indexing, versions and public pages.
    yjs_state: Mapped[bytes | None] = mapped_column(LargeBinary)


class PageVersion(UUIDPrimaryKey, Base):
    __tablename__ = "page_versions"

    page_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(500), default="")
    doc_json: Mapped[dict[str, Any]] = mapped_column(JSONB)
    # manual | auto | ai_edit | restore
    reason: Mapped[str] = mapped_column(String(20))
    created_by: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())


class PageLink(Base):
    """An @mention of one page inside another, for backlinks."""

    __tablename__ = "page_links"

    from_page_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True
    )
    to_page_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))

    __table_args__ = (Index("ix_page_links_to_page_id", "to_page_id"),)


class Favorite(Base):
    """A page or source a member pinned to their sidebar."""

    __tablename__ = "favorites"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(Text, primary_key=True)
    # page | source
    target_type: Mapped[str] = mapped_column(String(20), primary_key=True)
    target_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())
