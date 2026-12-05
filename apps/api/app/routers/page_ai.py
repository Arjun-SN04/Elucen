import uuid
from collections.abc import AsyncIterable

from fastapi import APIRouter
from fastapi.sse import EventSourceResponse, ServerSentEvent

from app.core.deps import (
    AIBudget,
    AIDep,
    EditorCtx,
    RateLimiterDep,
    SessionDep,
    SessionmakerDep,
    SettingsDep,
    ViewerCtx,
)
from app.core.ratelimit import enforce
from app.rag.retrieval import RetrievalParams
from app.schemas.page_ai import PageAskIn, PageDraftIn, PageWriteIn
from app.services import page_ai
from app.services import pages as pages_svc
from app.services.chat import AnswerEvent

router = APIRouter(prefix="/workspaces/{workspace_id}/pages/{page_id}/ai", tags=["pages"])


def _sse(events: AsyncIterable[AnswerEvent]) -> AsyncIterable[ServerSentEvent]:
    async def gen() -> AsyncIterable[ServerSentEvent]:
        async for e in events:
            yield ServerSentEvent(event=e.event, data=e.data)

    return gen()


@router.post(
    "/write", response_class=EventSourceResponse, operation_id="pageAiWrite", dependencies=[AIBudget]
)
async def write(
    page_id: uuid.UUID,
    body: PageWriteIn,
    ctx: EditorCtx,
    session: SessionDep,
    sessionmaker: SessionmakerDep,
    ai: AIDep,
    limiter: RateLimiterDep,
    settings: SettingsDep,
) -> AsyncIterable[ServerSentEvent]:
    """Rewrite selected text (improve, shorten, translate, ...) or continue writing. Streams
    `token`* then `done` with the full text."""
    await pages_svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    await session.close()
    await enforce(limiter, f"chat:{ctx.user.id}", limit=settings.chat_rate_limit_per_minute)
    async for event in _sse(
        page_ai.write(
            sessionmaker,
            ai,
            workspace_id=ctx.workspace.id,
            user_id=ctx.user.id,
            action=body.action,
            text=body.text,
            language=body.language,
            tone=body.tone,
            instruction=body.instruction,
        )
    ):
        yield event


@router.post(
    "/draft", response_class=EventSourceResponse, operation_id="pageAiDraft", dependencies=[AIBudget]
)
async def draft(
    page_id: uuid.UUID,
    body: PageDraftIn,
    ctx: EditorCtx,
    session: SessionDep,
    sessionmaker: SessionmakerDep,
    ai: AIDep,
    limiter: RateLimiterDep,
    settings: SettingsDep,
) -> AsyncIterable[ServerSentEvent]:
    """Draft a section from the workspace's sources with citations. Streams `retrieval`,
    `token`*, `citations` and `done`."""
    await pages_svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    await session.close()
    await enforce(limiter, f"chat:{ctx.user.id}", limit=settings.chat_rate_limit_per_minute)
    params = RetrievalParams(
        candidates=settings.retrieval_candidates,
        rerank_top_n=settings.rerank_top_n,
        max_chunks=settings.context_chunks,
        token_budget=settings.context_token_budget,
    )
    async for event in _sse(
        page_ai.draft(
            sessionmaker,
            ai,
            workspace_id=ctx.workspace.id,
            user_id=ctx.user.id,
            prompt=body.prompt,
            source_ids=body.source_ids,
            params=params,
        )
    ):
        yield event


@router.post("/ask", response_class=EventSourceResponse, operation_id="pageAiAsk", dependencies=[AIBudget])
async def ask(
    page_id: uuid.UUID,
    body: PageAskIn,
    ctx: ViewerCtx,
    session: SessionDep,
    sessionmaker: SessionmakerDep,
    ai: AIDep,
    limiter: RateLimiterDep,
    settings: SettingsDep,
) -> AsyncIterable[ServerSentEvent]:
    """Answer a question about this page. Streams `token`* then `done`."""
    page = await pages_svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id, archived=True)
    title = page.title
    await session.close()
    await enforce(limiter, f"chat:{ctx.user.id}", limit=settings.chat_rate_limit_per_minute)
    async for event in _sse(
        page_ai.ask(
            sessionmaker,
            ai,
            workspace_id=ctx.workspace.id,
            user_id=ctx.user.id,
            page_id=page_id,
            title=title,
            question=body.question,
            history=[t.model_dump() for t in body.history],
        )
    ):
        yield event
