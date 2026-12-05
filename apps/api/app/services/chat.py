"""Conversations and answering (docs/RAG.md, "Generation").

Conversations are private to the member who created them. Answers stream as events:
`retrieval` -> `token`* -> `citations` -> `done`, or `error`.

The stream opens its own short database sessions rather than holding one for the whole
answer, because an answer can take many seconds.
"""

import asyncio
import re
import time
import uuid
from collections.abc import AsyncGenerator
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import structlog
from sqlalchemy import delete, exists, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import AppError, NotFound
from app.db.base import utcnow
from app.db.models import (
    Conversation,
    Feedback,
    Message,
    MessageRole,
    Source,
    UsageEvent,
    UsageKind,
    Workspace,
)
from app.llm.client import LLMError, StreamResult
from app.llm.services import AIServices
from app.rag.prompting import (
    AnswerStyle,
    HistoryMessage,
    WebItem,
    answer_messages,
    citation_payload,
    condense_messages,
    followup_messages,
    general_messages,
    needs_web_messages,
    normalize_markers,
    parse_questions,
    resolve_all_citations,
    tidy_dashes,
    web_citation_payload,
    web_items,
)
from app.rag.retrieval import ContextItem, RetrievalParams, retrieve
from app.rag.web_search import WebResult
from app.schemas.workspace import AnswerSettings
from app.services.pagination import DEFAULT_LIMIT, decode_cursor, encode_cursor

log = structlog.get_logger(__name__)

DEFAULT_TITLE = "New chat"
TITLE_CHARS = 60


# ---------------------------------------------------------------------------- conversations


async def _valid_scope(
    session: AsyncSession, workspace_id: uuid.UUID, source_ids: list[uuid.UUID] | None
) -> list[str] | None:
    if source_ids is None:
        return None
    unique = list(dict.fromkeys(source_ids))
    found = set(
        (
            await session.scalars(
                select(Source.id).where(
                    Source.workspace_id == workspace_id, Source.id.in_(unique), Source.archived_at.is_(None)
                )
            )
        ).all()
    )
    missing = [str(s) for s in unique if s not in found]
    if missing:
        raise AppError(
            "Some selected sources don't exist.", code="invalid_scope", details={"source_ids": missing}
        )
    return [str(s) for s in unique]


async def create_conversation(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: str,
    *,
    title: str | None,
    source_ids: list[uuid.UUID] | None,
) -> Conversation:
    conversation = Conversation(
        workspace_id=workspace_id,
        created_by=user_id,
        title=(title or "").strip()[:200] or DEFAULT_TITLE,
        source_scope=await _valid_scope(session, workspace_id, source_ids),
    )
    session.add(conversation)
    await session.flush()
    return conversation


async def get_conversation(
    session: AsyncSession, workspace_id: uuid.UUID, user_id: str, conversation_id: uuid.UUID
) -> Conversation:
    conversation = await session.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.workspace_id == workspace_id,
            Conversation.created_by == user_id,
        )
    )
    if conversation is None:
        raise NotFound("Conversation not found.")
    return conversation


async def list_conversations(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: str,
    *,
    cursor: str | None,
    limit: int = DEFAULT_LIMIT,
    query: str | None = None,
) -> tuple[list[Conversation], str | None]:
    """Most recently active first. `query` matches the title or any message text."""
    stmt = (
        select(Conversation)
        .where(Conversation.workspace_id == workspace_id, Conversation.created_by == user_id)
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
        .limit(limit + 1)
    )
    if query and query.strip():
        pattern = (
            "%" + query.strip()[:200].replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        )
        in_messages = exists().where(
            Message.conversation_id == Conversation.id,
            Message.workspace_id == workspace_id,
            Message.content.ilike(pattern, escape="\\"),
        )
        stmt = stmt.where(Conversation.title.ilike(pattern, escape="\\") | in_messages)
    after = decode_cursor(cursor)
    if after is not None:
        updated = datetime.fromisoformat(str(after["updated_at"]))
        last_id = uuid.UUID(str(after["id"]))
        stmt = stmt.where(
            (Conversation.updated_at < updated)
            | ((Conversation.updated_at == updated) & (Conversation.id < last_id))
        )
    rows = list((await session.scalars(stmt)).all())
    items = rows[:limit]
    next_cursor = (
        encode_cursor({"updated_at": items[-1].updated_at.isoformat(), "id": items[-1].id})
        if len(rows) > limit
        else None
    )
    return items, next_cursor


async def update_conversation(
    session: AsyncSession,
    conversation: Conversation,
    *,
    title: str | None,
    source_ids: list[uuid.UUID] | None,
    set_scope: bool,
) -> Conversation:
    if title is not None:
        conversation.title = title.strip()[:200] or DEFAULT_TITLE
    if set_scope:
        conversation.source_scope = await _valid_scope(session, conversation.workspace_id, source_ids)
    await session.flush()
    return conversation


async def delete_conversation(session: AsyncSession, conversation: Conversation) -> None:
    await session.delete(conversation)
    await session.flush()


async def list_messages(session: AsyncSession, conversation: Conversation) -> list[Message]:
    return list(
        (
            await session.scalars(
                select(Message)
                .where(
                    Message.conversation_id == conversation.id,
                    Message.workspace_id == conversation.workspace_id,
                )
                .order_by(Message.id)
            )
        ).all()
    )


async def set_feedback(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: str,
    message_id: uuid.UUID,
    feedback: Feedback | None,
) -> Message:
    row = (
        await session.execute(
            select(Message)
            .join(Conversation, Conversation.id == Message.conversation_id)
            .where(
                Message.id == message_id,
                Message.workspace_id == workspace_id,
                Conversation.created_by == user_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise NotFound("Message not found.")
    if row.role != MessageRole.assistant:
        raise AppError("Feedback can only be given on answers.", code="not_an_answer")
    row.feedback = feedback
    await session.flush()
    return row


# ---------------------------------------------------------------------------- answering


@dataclass(frozen=True)
class AnswerEvent:
    event: str
    data: Any


@dataclass(frozen=True)
class AnswerRequest:
    workspace_id: uuid.UUID
    user_id: str
    conversation_id: uuid.UUID
    # None means regenerate the answer to the last question.
    content: str | None
    # Also search the web (only if the workspace allows it and a provider is configured).
    web_search: bool = False


async def prepare_question(session: AsyncSession, conversation: Conversation, content: str | None) -> str:
    """Save the user's question (or, when regenerating, drop the last answer) and return the
    question to answer. Commits so the question survives a failed answer."""
    messages = await list_messages(session, conversation)
    if content is None:
        last_user = next((m for m in reversed(messages) if m.role == MessageRole.user), None)
        if last_user is None:
            raise AppError("There's no question to regenerate an answer for.", code="nothing_to_regenerate")
        await session.execute(
            delete(Message).where(
                Message.conversation_id == conversation.id,
                Message.role == MessageRole.assistant,
                Message.id > last_user.id,
            )
        )
        question = last_user.content
    else:
        question = content.strip()
        session.add(
            Message(
                workspace_id=conversation.workspace_id,
                conversation_id=conversation.id,
                role=MessageRole.user,
                content=question,
            )
        )
        if conversation.title == DEFAULT_TITLE and not messages:
            conversation.title = (
                question if len(question) <= TITLE_CHARS else question[: TITLE_CHARS - 1] + "…"
            )
    conversation.updated_at = utcnow()
    await session.commit()
    return question


def _usage(
    workspace_id: uuid.UUID, user_id: str, model: str, tokens_in: int, tokens_out: int, kind: UsageKind
) -> UsageEvent:
    return UsageEvent(
        workspace_id=workspace_id,
        user_id=user_id,
        kind=kind,
        model=model,
        tokens_in=tokens_in,
        tokens_out=tokens_out,
    )


async def answer_stream(
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    request: AnswerRequest,
    *,
    params: RetrievalParams,
    web_results: int = 5,
) -> AsyncGenerator[AnswerEvent]:
    started = time.monotonic()
    usage: list[UsageEvent] = []
    try:
        async with sessionmaker() as session:
            workspace = await session.get(Workspace, request.workspace_id)
            answer_settings = AnswerSettings.of(workspace) if workspace else AnswerSettings()
            if request.web_search and not answer_settings.allow_web_search:
                raise AppError(
                    "Web search is turned off in this workspace's settings.", code="web_search_disabled"
                )
            if request.web_search and ai.web is None:
                raise AppError("Web search isn't set up on this server.", code="web_search_unavailable")
            conversation = await get_conversation(
                session, request.workspace_id, request.user_id, request.conversation_id
            )
            question = await prepare_question(session, conversation, request.content)
            history_rows = (await list_messages(session, conversation))[:-1]  # everything before the question
            scope = (
                [uuid.UUID(s) for s in conversation.source_scope]
                if conversation.source_scope is not None
                else None
            )
    except AppError as exc:
        yield AnswerEvent("error", {"message": exc.message, "code": exc.code})
        return
    history = [HistoryMessage(role=m.role.value, content=m.content) for m in history_rows]
    yield AnswerEvent("status", {"stage": "searching", "web": request.web_search})
    style = AnswerStyle(length=answer_settings.length, language=answer_settings.language)
    # An empty scope means general chat: no workspace sources, the model's own knowledge.
    general = scope is not None and len(scope) == 0

    try:
        query = question
        if history:
            condensed = await ai.fast.complete(condense_messages(question, history), max_tokens=120)
            query = condensed.text.strip().splitlines()[0] if condensed.text.strip() else question
            usage.append(
                _usage(
                    request.workspace_id,
                    request.user_id,
                    condensed.model,
                    condensed.tokens_in,
                    condensed.tokens_out,
                    UsageKind.chat,
                )
            )

        # The web search runs while the workspace is searched.
        search_web = request.web_search
        if general and not search_web and ai.web is not None and answer_settings.allow_web_search:
            search_web = await _needs_web(ai, query, request, usage)
        web_task: asyncio.Task[list[WebResult]] | None = (
            asyncio.create_task(ai.web.search(query, max_results=web_results))
            if search_web and ai.web is not None
            else None
        )
        items: list[ContextItem] = []
        if not general:
            async with sessionmaker() as session, session.begin():
                items, embed_tokens = await retrieve(
                    session,
                    workspace_id=request.workspace_id,
                    viewer_id=request.user_id,
                    query=query,
                    embedder=ai.embedder,
                    reranker=ai.reranker,
                    source_ids=scope,
                    params=params,
                )
            usage.append(
                _usage(
                    request.workspace_id, request.user_id, ai.embedder.model, embed_tokens, 0, UsageKind.embed
                )
            )
        web: list[WebItem] | None = None
        if web_task is not None:
            if not web_task.done():
                yield AnswerEvent("status", {"stage": "web", "passages": None if general else len(items)})
            found = await web_task
            web = web_items(found, first_marker=max((i.marker for i in items), default=0) + 1)
        yield AnswerEvent(
            "status",
            {
                "stage": "writing",
                "passages": None if general else len(items),
                "web_pages": len(web) if web is not None else None,
            },
        )
        candidates = [citation_payload(i) for i in items] + [web_citation_payload(w) for w in web or []]
        yield AnswerEvent(
            "retrieval",
            {"query": query, "candidates": candidates, "web_search": web is not None, "general": general},
        )

        result = StreamResult()
        messages = (
            general_messages(question, history, web=web, style=style)
            if general
            else answer_messages(question, items, history, web=web, style=style)
        )
        async for delta in ai.chat.stream(messages, result):
            yield AnswerEvent("token", {"text": delta})
        answer = tidy_dashes(normalize_markers(result.text.strip()))
        citations = resolve_all_citations(answer, items, web or [], await _page_starts(sessionmaker, items))
        yield AnswerEvent("citations", {"citations": citations})
        usage.append(
            _usage(
                request.workspace_id,
                request.user_id,
                result.model,
                result.tokens_in,
                result.tokens_out,
                UsageKind.chat,
            )
        )
        message_id = await _save_answer(
            sessionmaker,
            request,
            answer,
            citations,
            result,
            latency_ms=int((time.monotonic() - started) * 1000),
            usage=usage,
        )
        # `done` goes out as soon as the answer is saved, so the user can ask the next question;
        # follow-up suggestions arrive afterwards and are added to the saved message.
        yield AnswerEvent(
            "done",
            {
                "message_id": str(message_id),
                "model": result.model,
                "tokens_in": result.tokens_in,
                "tokens_out": result.tokens_out,
            },
        )
        followup_usage: list[UsageEvent] = []
        suggestions = await _followups(ai, question, answer, request, followup_usage)
        if suggestions:
            await _save_suggestions(sessionmaker, message_id, suggestions)
            yield AnswerEvent("suggestions", {"questions": suggestions, "message_id": str(message_id)})
        await _save_usage(sessionmaker, followup_usage)
    except LLMError as exc:
        await _save_usage(sessionmaker, usage)
        yield AnswerEvent("error", {"message": str(exc)})
    except Exception:
        log.exception("answer_failed", conversation_id=str(request.conversation_id))
        await _save_usage(sessionmaker, usage)
        yield AnswerEvent("error", {"message": "Something went wrong while answering. Please try again."})


async def _needs_web(ai: AIServices, query: str, request: AnswerRequest, usage: list[UsageEvent]) -> bool:
    """Whether a general-chat question needs current information from the web."""
    try:
        # Reasoning models spend tokens thinking before the YES/NO, so leave room.
        result = await ai.fast.complete(needs_web_messages(query), max_tokens=120)
    except Exception:
        return False
    usage.append(
        _usage(
            request.workspace_id,
            request.user_id,
            result.model,
            result.tokens_in,
            result.tokens_out,
            UsageKind.chat,
        )
    )
    return result.text.strip().upper().startswith("Y")


# A safety net for suggestions written as the assistant asking the user ("What would you like…?").
_ADDRESSED_TO_USER = re.compile(
    r"\b(would you like|are you (most )?interested|can you (give|share|tell me)|do you (want|need|have)"
    r"|how can i (help|assist)|your (question|research|interests?)|you'?d like)\b",
    re.IGNORECASE,
)


async def _followups(
    ai: AIServices, question: str, answer: str, request: AnswerRequest, usage: list[UsageEvent]
) -> list[str]:
    """Three follow-up questions. Best effort: a failure just means no suggestions."""
    if not answer:
        return []
    try:
        result = await ai.fast.complete(followup_messages(question, answer), max_tokens=400)
    except Exception:
        log.warning("followups_failed", conversation_id=str(request.conversation_id))
        return []
    usage.append(
        _usage(
            request.workspace_id,
            request.user_id,
            result.model,
            result.tokens_in,
            result.tokens_out,
            UsageKind.chat,
        )
    )
    if result.text.strip().upper().startswith("NONE"):
        return []
    asked = question.strip().lower().rstrip("?")
    return [
        q
        for q in parse_questions(result.text)
        if q.lower().rstrip("?") != asked and not _ADDRESSED_TO_USER.search(q)
    ]


async def _page_starts(
    sessionmaker: async_sessionmaker[AsyncSession], items: list[ContextItem]
) -> dict[uuid.UUID, list[int]]:
    source_ids = list({item.source_id for item in items})
    if not source_ids:
        return {}
    async with sessionmaker() as session:
        rows = await session.execute(
            select(Source.id, Source.metadata_["page_starts"]).where(Source.id.in_(source_ids))
        )
        return {sid: [int(x) for x in starts] for sid, starts in rows.all() if isinstance(starts, list)}


async def _save_suggestions(
    sessionmaker: async_sessionmaker[AsyncSession], message_id: uuid.UUID, suggestions: list[str]
) -> None:
    async with sessionmaker() as session:
        message = await session.get(Message, message_id)
        if message is not None:
            message.suggestions = suggestions
            await session.commit()


async def _save_usage(sessionmaker: async_sessionmaker[AsyncSession], usage: list[UsageEvent]) -> None:
    if not usage:
        return
    async with sessionmaker() as session:
        session.add_all(usage)
        await session.commit()


async def _save_answer(
    sessionmaker: async_sessionmaker[AsyncSession],
    request: AnswerRequest,
    answer: str,
    citations: list[dict[str, Any]],
    result: StreamResult,
    *,
    latency_ms: int,
    usage: list[UsageEvent],
    suggestions: list[str] | None = None,
) -> uuid.UUID:
    async with sessionmaker() as session:
        message = Message(
            workspace_id=request.workspace_id,
            conversation_id=request.conversation_id,
            role=MessageRole.assistant,
            content=answer,
            citations=citations,
            model=result.model,
            tokens_in=result.tokens_in,
            tokens_out=result.tokens_out,
            latency_ms=latency_ms,
            suggestions=suggestions or [],
        )
        session.add(message)
        session.add_all(usage)
        conversation = await session.get(Conversation, request.conversation_id)
        if conversation is not None:
            conversation.updated_at = utcnow()
        await session.commit()
        return message.id
