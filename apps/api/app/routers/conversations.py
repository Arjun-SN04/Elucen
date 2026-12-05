import uuid
from collections.abc import AsyncIterable
from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from fastapi.sse import EventSourceResponse, ServerSentEvent

from app.core.deps import (
    AIBudget,
    AIDep,
    RateLimiterDep,
    SessionDep,
    SessionmakerDep,
    SettingsDep,
    ViewerCtx,
    WorkspaceContext,
)
from app.core.ratelimit import enforce
from app.db.models import Feedback
from app.rag.retrieval import RetrievalParams
from app.schemas.chat import (
    ConversationCreate,
    ConversationDetail,
    ConversationOut,
    ConversationUpdate,
    FeedbackIn,
    MessageCreate,
    MessageOut,
    RegenerateIn,
)
from app.schemas.common import Page
from app.services import chat as svc
from app.services.pagination import DEFAULT_LIMIT, MAX_LIMIT

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["chat"])

Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]


@router.get("/conversations", operation_id="listConversations")
async def list_conversations(
    ctx: ViewerCtx,
    session: SessionDep,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
    q: Annotated[str | None, Query(max_length=200, description="Search titles and messages.")] = None,
) -> Page[ConversationOut]:
    """The caller's conversations in this workspace, most recently active first."""
    items, next_cursor = await svc.list_conversations(
        session, ctx.workspace.id, ctx.user.id, cursor=cursor, limit=limit, query=q
    )
    return Page(items=[ConversationOut.build(c) for c in items], next_cursor=next_cursor)


@router.post("/conversations", status_code=status.HTTP_201_CREATED, operation_id="createConversation")
async def create_conversation(
    body: ConversationCreate, ctx: ViewerCtx, session: SessionDep
) -> ConversationOut:
    conversation = await svc.create_conversation(
        session, ctx.workspace.id, ctx.user.id, title=body.title, source_ids=body.source_ids
    )
    await session.commit()
    return ConversationOut.build(conversation)


@router.get("/conversations/{conversation_id}", operation_id="getConversation")
async def get_conversation(
    conversation_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep
) -> ConversationDetail:
    conversation = await svc.get_conversation(session, ctx.workspace.id, ctx.user.id, conversation_id)
    messages = await svc.list_messages(session, conversation)
    return ConversationDetail(
        **ConversationOut.build(conversation).model_dump(),
        messages=[MessageOut.build(m) for m in messages],
    )


@router.patch("/conversations/{conversation_id}", operation_id="updateConversation")
async def update_conversation(
    conversation_id: uuid.UUID, body: ConversationUpdate, ctx: ViewerCtx, session: SessionDep
) -> ConversationOut:
    """Rename, or change the source scope (send `source_ids: null` for all sources)."""
    conversation = await svc.get_conversation(session, ctx.workspace.id, ctx.user.id, conversation_id)
    await svc.update_conversation(
        session,
        conversation,
        title=body.title,
        source_ids=body.source_ids,
        set_scope="source_ids" in body.model_fields_set,
    )
    await session.commit()
    return ConversationOut.build(conversation)


@router.delete(
    "/conversations/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteConversation",
)
async def delete_conversation(conversation_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> None:
    conversation = await svc.get_conversation(session, ctx.workspace.id, ctx.user.id, conversation_id)
    await svc.delete_conversation(session, conversation)
    await session.commit()


@dataclass(frozen=True)
class _AnswerTarget:
    ctx: WorkspaceContext
    conversation_id: uuid.UUID


async def _answer_target(
    conversation_id: uuid.UUID,
    ctx: ViewerCtx,
    sessionmaker: SessionmakerDep,
    limiter: RateLimiterDep,
    settings: SettingsDep,
) -> _AnswerTarget:
    """Checks run before the stream starts, so failures are normal JSON errors. Uses its own
    short session so no connection is held while the answer streams."""
    async with sessionmaker() as session:
        await svc.get_conversation(session, ctx.workspace.id, ctx.user.id, conversation_id)
    await enforce(limiter, f"chat:{ctx.user.id}", limit=settings.chat_rate_limit_per_minute)
    return _AnswerTarget(ctx=ctx, conversation_id=conversation_id)


AnswerTarget = Annotated[_AnswerTarget, Depends(_answer_target)]


def _params(settings: SettingsDep) -> RetrievalParams:
    return RetrievalParams(
        candidates=settings.retrieval_candidates,
        rerank_top_n=settings.rerank_top_n,
        max_chunks=settings.context_chunks,
        token_budget=settings.context_token_budget,
    )


async def _stream(
    target: _AnswerTarget,
    content: str | None,
    sessionmaker: SessionmakerDep,
    ai: AIDep,
    settings: SettingsDep,
    *,
    web_search: bool = False,
) -> AsyncIterable[ServerSentEvent]:
    request = svc.AnswerRequest(
        workspace_id=target.ctx.workspace.id,
        user_id=target.ctx.user.id,
        conversation_id=target.conversation_id,
        content=content,
        web_search=web_search,
    )
    async for event in svc.answer_stream(
        sessionmaker, ai, request, params=_params(settings), web_results=settings.web_search_results
    ):
        yield ServerSentEvent(event=event.event, data=event.data)


@router.post(
    "/conversations/{conversation_id}/messages",
    response_class=EventSourceResponse,
    operation_id="sendMessage",
    dependencies=[AIBudget],
)
async def send_message(
    body: MessageCreate, target: AnswerTarget, sessionmaker: SessionmakerDep, ai: AIDep, settings: SettingsDep
) -> AsyncIterable[ServerSentEvent]:
    """Ask a question. Streams `retrieval`, `token`*, `citations` and `done` events (or `error`)."""
    async for event in _stream(target, body.content, sessionmaker, ai, settings, web_search=body.web_search):
        yield event


@router.post(
    "/conversations/{conversation_id}/regenerate",
    response_class=EventSourceResponse,
    operation_id="regenerateAnswer",
    dependencies=[AIBudget],
)
async def regenerate(
    target: AnswerTarget,
    sessionmaker: SessionmakerDep,
    ai: AIDep,
    settings: SettingsDep,
    body: RegenerateIn | None = None,
) -> AsyncIterable[ServerSentEvent]:
    """Replace the last answer with a new one. Streams the same events as sending a message."""
    web_search = body.web_search if body else False
    async for event in _stream(target, None, sessionmaker, ai, settings, web_search=web_search):
        yield event


@router.post("/messages/{message_id}/feedback", operation_id="setMessageFeedback")
async def set_feedback(
    message_id: uuid.UUID, body: FeedbackIn, ctx: ViewerCtx, session: SessionDep
) -> MessageOut:
    message = await svc.set_feedback(
        session,
        ctx.workspace.id,
        ctx.user.id,
        message_id,
        Feedback(body.feedback) if body.feedback else None,
    )
    await session.commit()
    return MessageOut.build(message)
