import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints

from app.db.models import AgentRun, AgentStep, AudioOverview, StudySet
from app.schemas.chat import Citation
from app.schemas.common import ApiModel

Goal = Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=2000)]
Focus = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]
SourceIds = Annotated[list[uuid.UUID], Field(min_length=1, max_length=20)]

RunStatus = Literal["queued", "running", "done", "failed", "cancelled"]
StepType = Literal["plan", "tool_call", "observation", "draft", "final"]


# ---------------------------------------------------------------------------- research


class ResearchCreate(ApiModel):
    goal: Goal
    use_web: bool = True


class RunOut(ApiModel):
    id: uuid.UUID
    goal: str
    use_web: bool
    status: RunStatus
    error: str | None
    result_page_id: uuid.UUID | None
    tokens: int
    created_by: str
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None

    @classmethod
    def build(cls, run: AgentRun) -> "RunOut":
        return cls(
            id=run.id,
            goal=run.goal,
            use_web=run.use_web,
            status=run.status,
            error=run.error,
            result_page_id=run.result_page_id,
            tokens=run.tokens,
            created_by=run.created_by,
            created_at=run.created_at,
            started_at=run.started_at,
            finished_at=run.finished_at,
        )


class StepOut(ApiModel):
    id: uuid.UUID
    ordinal: int
    type: StepType
    payload: dict[str, Any] = Field(
        description="The node (plan, search_sources, web_search, read, draft, critique, finalize) "
        "and what it did."
    )
    created_at: datetime

    @classmethod
    def build(cls, step: AgentStep) -> "StepOut":
        return cls(
            id=step.id,
            ordinal=step.ordinal,
            type=step.type,
            payload=step.payload,
            created_at=step.created_at,
        )


class RunLimits(ApiModel):
    max_steps: int
    token_budget: int
    timeout_seconds: int


class RunDetail(ApiModel):
    run: RunOut
    steps: list[StepOut]
    limits: RunLimits


# ---------------------------------------------------------------------------- audio overviews


class AudioCreate(ApiModel):
    source_ids: SourceIds
    focus: Focus = ""


class ScriptLineOut(ApiModel):
    speaker: Literal["A", "B"]
    text: str
    start_ms: int | None = None
    end_ms: int | None = None


class AudioOut(ApiModel):
    id: uuid.UUID
    title: str
    status: Literal["queued", "scripting", "speaking", "done", "failed"]
    error: str | None
    source_ids: list[uuid.UUID]
    focus: str
    duration_ms: int | None
    created_by: str
    created_at: datetime

    @classmethod
    def build(cls, row: AudioOverview) -> "AudioOut":
        return cls(
            id=row.id,
            title=row.title,
            status=row.status,
            error=row.error,
            source_ids=[uuid.UUID(s) for s in row.source_ids],
            focus=row.focus,
            duration_ms=row.duration_ms,
            created_by=row.created_by,
            created_at=row.created_at,
        )


class AudioDetail(AudioOut):
    script: list[ScriptLineOut]
    # Short-lived link to the MP3, when it's ready.
    audio_url: str | None = None


# ---------------------------------------------------------------------------- study sets


class StudyCreate(ApiModel):
    type: Literal["flashcards", "quiz"]
    source_ids: SourceIds
    focus: Focus = ""
    count: int = Field(default=10, ge=3, le=30)


class StudyItem(ApiModel):
    """A flashcard (front, back) or a quiz question (question, options, answer, explanation)."""

    front: str | None = None
    back: str | None = None
    question: str | None = None
    options: list[str] | None = None
    answer: int | None = None
    explanation: str | None = None
    citation: Citation | None = None


class StudyOut(ApiModel):
    id: uuid.UUID
    type: Literal["flashcards", "quiz"]
    title: str
    status: Literal["queued", "running", "done", "failed"]
    error: str | None
    source_ids: list[uuid.UUID]
    focus: str
    item_count: int
    progress: dict[str, int] = Field(
        description="The viewer's practice results: best, last and attempts, scored out of item_count."
    )
    created_by: str
    created_at: datetime

    @classmethod
    def build(cls, row: StudySet, viewer_id: str) -> "StudyOut":
        return cls(
            id=row.id,
            type=row.type,
            title=row.title,
            status=row.status,
            error=row.error,
            source_ids=[uuid.UUID(s) for s in row.source_ids],
            focus=row.focus,
            item_count=len(row.items),
            progress={k: int(v) for k, v in (row.progress.get(viewer_id) or {}).items()},
            created_by=row.created_by,
            created_at=row.created_at,
        )


class StudyDetail(StudyOut):
    items: list[StudyItem]


class PracticeResult(ApiModel):
    score: int = Field(ge=0, le=100)
