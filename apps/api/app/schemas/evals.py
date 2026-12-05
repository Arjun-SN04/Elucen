import uuid
from datetime import datetime
from typing import Annotated, Any

from pydantic import Field, StringConstraints

from app.schemas.common import ApiModel

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Question = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
Reference = Annotated[str, StringConstraints(strip_whitespace=True, max_length=8000)]


class EvalSetCreate(ApiModel):
    name: Name
    description: Annotated[str, StringConstraints(max_length=2000)] = ""


class EvalSetUpdate(ApiModel):
    name: Name | None = None
    description: Annotated[str, StringConstraints(max_length=2000)] | None = None


class EvalCaseIn(ApiModel):
    question: Question
    # The ideal answer. Needed for the context precision and recall scores.
    reference: Reference | None = None
    # Limit retrieval to these sources (null = the whole workspace).
    source_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)


class EvalCasesIn(ApiModel):
    cases: list[EvalCaseIn] = Field(min_length=1, max_length=100)


class EvalCaseUpdate(ApiModel):
    question: Question | None = None
    reference: Reference | None = None


class EvalCaseOut(ApiModel):
    id: uuid.UUID
    question: str
    reference: str | None
    source_ids: list[uuid.UUID] | None
    created_at: datetime


class EvalScores(ApiModel):
    faithfulness: float | None = None
    answer_relevancy: float | None = None
    context_precision: float | None = None
    context_recall: float | None = None


class EvalRunSummary(ApiModel):
    id: uuid.UUID
    set_id: uuid.UUID
    label: str
    status: str
    error: str | None
    case_count: int
    cases_done: int
    scores: EvalScores
    config: dict[str, Any]
    tokens: int
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class EvalCaseResult(ApiModel):
    case_id: uuid.UUID
    question: str
    reference: str | None
    answer: str
    contexts: list[str]
    scores: EvalScores
    latency_ms: int | None
    error: str | None


class EvalRunOut(EvalRunSummary):
    results: list[EvalCaseResult]


class EvalSetOut(ApiModel):
    id: uuid.UUID
    name: str
    description: str
    case_count: int
    latest_run: EvalRunSummary | None
    created_at: datetime
    updated_at: datetime


class EvalSetDetail(EvalSetOut):
    cases: list[EvalCaseOut]


class EvalRunCreate(ApiModel):
    label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
