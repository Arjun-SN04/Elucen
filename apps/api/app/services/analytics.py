"""Workspace analytics for admins: questions asked, the sources answers cite most, and questions
the workspace couldn't answer (so admins know which sources to add).

Only aggregates and question text are shown: conversations stay private to their members, so no
answer links or askers are exposed.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import Date, and_, cast, func, literal_column, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db.base import utcnow
from app.db.models import Conversation, Feedback, Message, MessageRole, Source

# The answer prompts' wording when the sources have nothing relevant (prompts/answer_*.md).
NOT_FOUND = "%couldn't find this%"


@dataclass(frozen=True)
class DayCount:
    day: date
    questions: int


@dataclass(frozen=True)
class SourceCount:
    source_id: uuid.UUID
    title: str
    type: str
    citations: int
    answers: int


@dataclass(frozen=True)
class Unanswered:
    question: str
    reason: str  # not_found | thumbs_down
    asked_at: datetime


@dataclass(frozen=True)
class Analytics:
    since: datetime
    questions: int
    conversations: int
    askers: int
    answers: int
    thumbs_up: int
    thumbs_down: int
    avg_latency_ms: int | None
    per_day: list[DayCount]
    top_sources: list[SourceCount]
    unanswered: list[Unanswered]
    unanswered_count: int


async def workspace_analytics(session: AsyncSession, workspace_id: uuid.UUID, *, days: int) -> Analytics:
    since_day = utcnow().date() - timedelta(days=days - 1)
    since = datetime(since_day.year, since_day.month, since_day.day, tzinfo=utcnow().tzinfo)
    in_range = and_(Message.workspace_id == workspace_id, Message.created_at >= since)

    q = (
        await session.execute(
            select(
                func.count().filter(Message.role == MessageRole.user),
                func.count(func.distinct(Message.conversation_id)).filter(Message.role == MessageRole.user),
                func.count().filter(Message.role == MessageRole.assistant),
                func.count().filter(Message.feedback == Feedback.up),
                func.count().filter(Message.feedback == Feedback.down),
                func.avg(Message.latency_ms).filter(Message.role == MessageRole.assistant),
            ).where(in_range)
        )
    ).one()
    askers = await session.scalar(
        select(func.count(func.distinct(Conversation.created_by)))
        .select_from(Message)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .where(in_range, Message.role == MessageRole.user)
    )

    day = cast(Message.created_at, Date)
    counts = dict(
        (
            await session.execute(
                select(day, func.count()).where(in_range, Message.role == MessageRole.user).group_by(day)
            )
        ).all()
    )
    per_day = [
        DayCount(d, int(counts.get(d, 0))) for d in (since_day + timedelta(days=i) for i in range(days))
    ]

    # Each citation is an element of the answer's `citations` array.
    cited = func.jsonb_array_elements(Message.citations).table_valued("value").alias("cited")
    source_id = cited.c.value.op("->>")(literal_column("'source_id'"))
    rows = (
        await session.execute(
            select(source_id.label("sid"), func.count(), func.count(func.distinct(Message.id)))
            .select_from(Message)
            .join(cited, literal_column("true"))
            .where(in_range, Message.role == MessageRole.assistant, source_id.is_not(None))
            .group_by(source_id)
            .order_by(func.count().desc())
            .limit(10)
        )
    ).all()
    ids = [uuid.UUID(r[0]) for r in rows]
    sources = {
        s.id: s
        for s in (
            await session.scalars(
                select(Source).where(Source.id.in_(ids), Source.workspace_id == workspace_id)
            )
        )
    }
    top_sources = [
        SourceCount(sid, sources[sid].title, sources[sid].type.value, int(r[1]), int(r[2]))
        for sid, r in zip(ids, rows, strict=True)
        if sid in sources
    ]

    # The question each poor answer replied to: the latest user message before it.
    question = aliased(Message)
    asked = (
        select(question.content)
        .where(
            question.conversation_id == Message.conversation_id,
            question.role == MessageRole.user,
            question.created_at <= Message.created_at,
        )
        .order_by(question.created_at.desc())
        .limit(1)
        .scalar_subquery()
    )
    poor = and_(
        in_range,
        Message.role == MessageRole.assistant,
        or_(Message.content.ilike(NOT_FOUND), Message.feedback == Feedback.down),
    )
    unanswered_count = await session.scalar(select(func.count()).select_from(Message).where(poor))
    unanswered = [
        Unanswered(
            question=text or "",
            reason="thumbs_down" if feedback == Feedback.down else "not_found",
            asked_at=created,
        )
        for text, feedback, created in (
            await session.execute(
                select(asked, Message.feedback, Message.created_at)
                .where(poor)
                .order_by(Message.created_at.desc())
                .limit(50)
            )
        ).all()
        if text
    ]

    return Analytics(
        since=since,
        questions=int(q[0]),
        conversations=int(q[1]),
        askers=int(askers or 0),
        answers=int(q[2]),
        thumbs_up=int(q[3]),
        thumbs_down=int(q[4]),
        avg_latency_ms=int(q[5]) if q[5] is not None else None,
        per_day=per_day,
        top_sources=top_sources,
        unanswered=unanswered,
        unanswered_count=int(unanswered_count or 0),
    )
