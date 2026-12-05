import uuid
from typing import Any

from sqlalchemy import ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey


class DbProperty(UUIDPrimaryKey, Timestamps, Base):
    """A column of a database page. The row's title is built in (the row page's title), so it
    isn't stored here.

    `config` by type: select/multi_select `{"options": [{"id", "name", "color"}]}`, relation
    `{"database_id"}`, number `{"format"}`, ai `{"prompt", "auto_update", "run": {...}}`.
    """

    __tablename__ = "db_properties"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    database_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    # text | number | select | multi_select | date | person | checkbox | url | relation | ai
    type: Mapped[str] = mapped_column(String(20))
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    position: Mapped[str] = mapped_column(String(128))

    __table_args__ = (Index("ix_db_properties_database_position", "database_id", "position"),)


class DbRow(Base):
    """A database row. The row is a page (kind `database_row`, child of the database page),
    so it has a title, a body, comments and versions like any page; this holds its values."""

    __tablename__ = "db_rows"

    page_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True)
    database_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    # Keyed by property id.
    values: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    # AI column bookkeeping, keyed by property id: {"input": hash of the filled prompt, "error"}.
    ai_meta: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")

    __table_args__ = (Index("ix_db_rows_database_id", "database_id"),)


class DbView(UUIDPrimaryKey, Timestamps, Base):
    """A saved way of looking at a database: table, board or calendar, with its filter, sorts,
    grouping and visible columns in `config`."""

    __tablename__ = "db_views"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    database_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    # table | board | calendar
    type: Mapped[str] = mapped_column(String(20))
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    position: Mapped[str] = mapped_column(String(128))

    __table_args__ = (Index("ix_db_views_database_position", "database_id", "position"),)
