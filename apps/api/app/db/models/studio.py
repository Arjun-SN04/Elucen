"""AI extras (Phase 5): research agent runs, audio overviews and study sets."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey


class AgentRun(UUIDPrimaryKey, Timestamps, Base):
    """One research agent run: a goal, the steps it took, and the page it wrote."""

    __tablename__ = "agent_runs"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    created_by: Mapped[str] = mapped_column(Text)
    goal: Mapped[str] = mapped_column(Text)
    # Search the web as well as the workspace's sources.
    use_web: Mapped[bool] = mapped_column(default=True, server_default="true")
    # queued | running | done | failed | cancelled
    status: Mapped[str] = mapped_column(String(20), default="queued", server_default="queued")
    error: Mapped[str | None] = mapped_column(Text)
    result_page_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("pages.id", ondelete="SET NULL"))
    tokens: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    cost_usd: Mapped[float] = mapped_column(Numeric(10, 6), default=0, server_default="0")
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (Index("ix_agent_runs_workspace_created", "workspace_id", "created_at"),)


class AgentStep(UUIDPrimaryKey, Timestamps, Base):
    """One step of a run, in order. `payload` holds the node name and what it did."""

    __tablename__ = "agent_steps"

    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("agent_runs.id", ondelete="CASCADE"))
    ordinal: Mapped[int] = mapped_column(Integer)
    # plan | tool_call | observation | draft | final
    type: Mapped[str] = mapped_column(String(20))
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")

    __table_args__ = (Index("ix_agent_steps_run_ordinal", "run_id", "ordinal", unique=True),)


class AudioOverview(UUIDPrimaryKey, Timestamps, Base):
    """A two-host spoken summary of some sources.

    `script` is a list of lines `{"speaker": "A"|"B", "text", "start_ms", "end_ms"}`; the times are
    filled in once the audio is made, for the synced transcript."""

    __tablename__ = "audio_overviews"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    created_by: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(String(300), default="", server_default="")
    source_ids: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    # Optional steer from the user ("focus on the methods").
    focus: Mapped[str] = mapped_column(Text, default="", server_default="")
    # queued | scripting | speaking | done | failed
    status: Mapped[str] = mapped_column(String(20), default="queued", server_default="queued")
    error: Mapped[str | None] = mapped_column(Text)
    script: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, server_default="[]")
    storage_key: Mapped[str | None] = mapped_column(Text)
    duration_ms: Mapped[int | None] = mapped_column(Integer)

    __table_args__ = (Index("ix_audio_overviews_workspace_created", "workspace_id", "created_at"),)


class StudySet(UUIDPrimaryKey, Timestamps, Base):
    """Flashcards or a multiple-choice quiz made from sources. Every item carries a citation.

    flashcards: `{"front", "back", "citation"}`; quiz: `{"question", "options", "answer", "explanation",
    "citation"}` (`answer` is the index of the right option)."""

    __tablename__ = "study_sets"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    created_by: Mapped[str] = mapped_column(Text)
    # flashcards | quiz
    type: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(300), default="", server_default="")
    source_ids: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    focus: Mapped[str] = mapped_column(Text, default="", server_default="")
    # queued | running | done | failed
    status: Mapped[str] = mapped_column(String(20), default="queued", server_default="queued")
    error: Mapped[str | None] = mapped_column(Text)
    items: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, server_default="[]")
    # Practice results by user id: {"best": int, "last": int, "attempts": int}, out of len(items).
    progress: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")

    __table_args__ = (Index("ix_study_sets_workspace_created", "workspace_id", "created_at"),)
