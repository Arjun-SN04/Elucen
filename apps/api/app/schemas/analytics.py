import uuid
from datetime import date, datetime
from typing import Literal

from app.schemas.common import ApiModel


class DayCountOut(ApiModel):
    day: date
    questions: int


class SourceCountOut(ApiModel):
    source_id: uuid.UUID
    title: str
    type: str
    # Times cited, and answers that cite it.
    citations: int
    answers: int


class UnansweredOut(ApiModel):
    question: str
    reason: Literal["not_found", "thumbs_down"]
    asked_at: datetime


class AnalyticsOut(ApiModel):
    since: datetime
    days: int
    questions: int
    conversations: int
    askers: int
    answers: int
    thumbs_up: int
    thumbs_down: int
    avg_latency_ms: int | None
    per_day: list[DayCountOut]
    top_sources: list[SourceCountOut]
    unanswered: list[UnansweredOut]
    unanswered_count: int
