"""Answer-quality evaluation (Phase 6): sets of test questions, and runs that answer and score them."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey


class EvalSet(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "eval_sets"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    created_by: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")


class EvalCase(UUIDPrimaryKey, Timestamps, Base):
    """A test question. `reference` (the ideal answer) enables the context precision and recall
    scores; `source_ids` limits retrieval to some sources, like a scoped chat."""

    __tablename__ = "eval_cases"

    set_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("eval_sets.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    question: Mapped[str] = mapped_column(Text)
    reference: Mapped[str | None] = mapped_column(Text)
    source_ids: Mapped[list[str] | None] = mapped_column(JSONB)


class EvalRun(UUIDPrimaryKey, Timestamps, Base):
    """One run of a set. `results` has one entry per case:
    `{case_id, question, reference, answer, contexts, scores, latency_ms, error}`; `scores` holds the
    averages per metric. `config` records the models and retrieval settings, to compare runs."""

    __tablename__ = "eval_runs"

    set_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("eval_sets.id", ondelete="CASCADE"))
    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    created_by: Mapped[str] = mapped_column(Text)
    label: Mapped[str] = mapped_column(String(200), default="", server_default="")
    # queued | running | done | failed
    status: Mapped[str] = mapped_column(String(20), default="queued", server_default="queued")
    error: Mapped[str | None] = mapped_column(Text)
    case_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    cases_done: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    scores: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    results: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, server_default="[]")
    tokens: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (Index("ix_eval_runs_set_created", "set_id", "created_at"),)
