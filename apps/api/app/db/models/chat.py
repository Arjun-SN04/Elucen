import enum
import uuid
from typing import Any

from sqlalchemy import ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey
from app.db.models.workspace import _pg_enum


class MessageRole(enum.StrEnum):
    user = "user"
    assistant = "assistant"


class Feedback(enum.StrEnum):
    up = "up"
    down = "down"


class Conversation(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "conversations"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    created_by: Mapped[str] = mapped_column(Text)
    # List of source ids (as strings) the conversation is limited to; null means all sources.
    source_scope: Mapped[list[str] | None] = mapped_column(JSONB)

    __table_args__ = (Index("ix_conversations_workspace_id_created_by", "workspace_id", "created_by"),)


class Message(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "messages"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[MessageRole] = mapped_column(_pg_enum(MessageRole, "message_role"))
    content: Mapped[str] = mapped_column(Text)
    # [{marker, chunk_id, source_id, source_title, source_type, locator, quote}]
    citations: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, server_default="[]")
    model: Mapped[str | None] = mapped_column(String(200))
    tokens_in: Mapped[int | None] = mapped_column(Integer)
    tokens_out: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    feedback: Mapped[Feedback | None] = mapped_column(_pg_enum(Feedback, "message_feedback"))
    # Follow-up questions suggested under an answer.
    suggestions: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
