import enum
import uuid
from decimal import Decimal

from sqlalchemy import ForeignKey, Index, Integer, Numeric, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey
from app.db.models.workspace import _pg_enum


class UsageKind(enum.StrEnum):
    chat = "chat"
    embed = "embed"
    ai_column = "ai_column"
    agent = "agent"
    tts = "tts"
    eval = "eval"


class UsageEvent(UUIDPrimaryKey, Timestamps, Base):
    """One billable AI call. Plan limits (Phase 6) are enforced from these rows."""

    __tablename__ = "usage_events"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    user_id: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[UsageKind] = mapped_column(_pg_enum(UsageKind, "usage_kind"))
    model: Mapped[str | None] = mapped_column(Text)
    tokens_in: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    tokens_out: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 6), default=Decimal(0), server_default="0")

    __table_args__ = (Index("ix_usage_events_workspace_id_created_at", "workspace_id", "created_at"),)
