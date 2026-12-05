"""The public API, authenticated with a workspace API key (`Authorization: Bearer elk_…`).

The key decides the workspace, so paths don't name one. Requests act as the key's creator with
their current role, and are rate limited per key.
"""

import uuid
from contextlib import aclosing
from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core import tracing
from app.core.deps import (
    AIDep,
    JobQueueDep,
    RateLimiterDep,
    SessionDep,
    SessionmakerDep,
    SettingsDep,
    StorageDep,
    WorkspaceContext,
    route_name,
)
from app.core.errors import AppError, Forbidden, NotAuthenticated
from app.core.ratelimit import enforce
from app.core.security import AuthUser
from app.db.models import Role, SourceStatus
from app.rag.parsing.web import ensure_public_url
from app.rag.prompting import normalize_markers, tidy_dashes
from app.rag.retrieval import RetrievalParams
from app.rag.types import ParseError
from app.schemas.api_keys import AskIn, AskOut, WhoAmIOut
from app.schemas.chat import Citation
from app.schemas.common import Page
from app.schemas.source import FileSourceCreate, SourceCreate, SourceOut, UploadUrlOut, UploadUrlRequest
from app.services import api_keys as keys
from app.services import chat, plans
from app.services import sources as source_svc
from app.services.pagination import DEFAULT_LIMIT, MAX_LIMIT

router = APIRouter(prefix="/api", tags=["public-api"])

_bearer = HTTPBearer(auto_error=False, description="Workspace API key (elk_…)")


@dataclass(frozen=True)
class KeyContext(WorkspaceContext):
    key_id: uuid.UUID
    key_name: str
    key_prefix: str


async def key_context(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    sessionmaker: SessionmakerDep,
    limiter: RateLimiterDep,
    settings: SettingsDep,
    request: Request,
) -> KeyContext:
    token = credentials.credentials if credentials and credentials.scheme.lower() == "bearer" else ""
    if not keys.looks_like_key(token):
        raise NotAuthenticated("Missing API key. Send it as `Authorization: Bearer elk_…`.")
    # A short session of its own: the ask endpoint must not hold a connection while answering.
    async with sessionmaker() as session:
        access = await keys.authenticate(session, token)
        await session.commit()
    await enforce(limiter, f"apikey:{access.key.id}", limit=settings.api_rate_limit_per_minute)
    tracing.bind(
        feature=f"api.{route_name(request)}", workspace_id=access.workspace.id, user_id=access.key.created_by
    )
    return KeyContext(
        user=AuthUser(id=access.key.created_by, email=access.email, name=access.name),
        workspace=access.workspace,
        role=access.role,
        key_id=access.key.id,
        key_name=access.key.name,
        key_prefix=access.key.prefix,
    )


KeyCtx = Annotated[KeyContext, Depends(key_context)]


def _require_editor(ctx: KeyContext) -> None:
    if not ctx.role.at_least(Role.editor):
        raise Forbidden("This API key's creator needs the editor role or higher to add sources.")


@router.get("/me", operation_id="apiWhoAmI")
async def who_am_i(ctx: KeyCtx) -> WhoAmIOut:
    """The workspace and key a request is made with."""
    return WhoAmIOut(
        workspace_id=ctx.workspace.id,
        workspace_name=ctx.workspace.name,
        key_name=ctx.key_name,
        key_prefix=ctx.key_prefix,
        role=ctx.role.value,
    )


@router.get("/sources", operation_id="apiListSources")
async def list_sources(
    ctx: KeyCtx,
    session: SessionDep,
    cursor: str | None = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    status: SourceStatus | None = None,
) -> Page[SourceOut]:
    items, next_cursor = await source_svc.list_sources(
        session, ctx.workspace.id, cursor=cursor, limit=limit, status=status, source_type=None, tag=None
    )
    return Page(items=[SourceOut.build(s) for s in items], next_cursor=next_cursor)


@router.get("/sources/{source_id}", operation_id="apiGetSource")
async def get_source(source_id: uuid.UUID, ctx: KeyCtx, session: SessionDep) -> SourceOut:
    """A source, including its processing `status` (poll until `ready`)."""
    return SourceOut.build(await source_svc.get_source(session, ctx.workspace.id, source_id))


@router.post("/sources/upload-url", operation_id="apiCreateSourceUploadUrl")
async def create_upload_url(
    body: UploadUrlRequest, ctx: KeyCtx, session: SessionDep, storage: StorageDep, settings: SettingsDep
) -> UploadUrlOut:
    """Step one of adding a file: PUT the file to `upload_url` with the given headers, then
    register it with `POST /api/sources` (`kind: "file"`)."""
    _require_editor(ctx)
    await plans.require_source_room(session, ctx.workspace, new_bytes=body.size_bytes)
    ticket = await source_svc.create_upload(
        storage,
        ctx.workspace,
        filename=body.filename,
        size_bytes=body.size_bytes,
        max_bytes=settings.max_upload_bytes,
        expires_in=settings.presigned_url_ttl_seconds,
    )
    return UploadUrlOut(
        upload_url=ticket.upload_url,
        storage_key=ticket.storage_key,
        headers={"Content-Type": ticket.content_type},
        expires_in=ticket.expires_in,
    )


@router.post("/sources", status_code=status.HTTP_201_CREATED, operation_id="apiCreateSource")
async def create_source(
    body: SourceCreate,
    ctx: KeyCtx,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
    jobs: JobQueueDep,
) -> SourceOut:
    """Add an uploaded file, a web page or a YouTube video. Processing runs in the background."""
    _require_editor(ctx)
    await plans.require_source_room(session, ctx.workspace)
    if isinstance(body, FileSourceCreate):
        source = await source_svc.register_file(
            session,
            storage,
            ctx.workspace,
            ctx.user.id,
            storage_key=body.storage_key,
            filename=body.filename,
            title=body.title,
            max_bytes=settings.max_upload_bytes,
        )
    else:
        url = str(body.url)
        try:
            await ensure_public_url(url)
        except ParseError as exc:
            raise AppError(str(exc), code="invalid_url") from exc
        source = await source_svc.register_link(
            session, ctx.workspace, ctx.user.id, url=url, title=body.title
        )
    await session.commit()
    jobs.enqueue_ingest(source.id)
    return SourceOut.build(source)


@router.post("/ask", operation_id="apiAsk")
async def ask(
    body: AskIn,
    ctx: KeyCtx,
    sessionmaker: SessionmakerDep,
    limiter: RateLimiterDep,
    ai: AIDep,
    settings: SettingsDep,
) -> AskOut:
    """Ask a question and get the whole cited answer back. The question and answer are saved as
    a conversation of the key's creator; pass `conversation_id` to ask a follow-up."""
    await enforce(limiter, f"apikey-ask:{ctx.key_id}", limit=settings.chat_rate_limit_per_minute)
    async with sessionmaker() as session:
        await plans.require_ai_tokens(session, ctx.workspace)
        if body.conversation_id is not None:
            conversation = await chat.get_conversation(
                session, ctx.workspace.id, ctx.user.id, body.conversation_id
            )
        else:
            conversation = await chat.create_conversation(
                session, ctx.workspace.id, ctx.user.id, title=None, source_ids=body.source_ids
            )
        conversation_id = conversation.id
        await session.commit()

    request = chat.AnswerRequest(
        workspace_id=ctx.workspace.id,
        user_id=ctx.user.id,
        conversation_id=conversation_id,
        content=body.question,
        web_search=body.web_search,
    )
    params = RetrievalParams(
        candidates=settings.retrieval_candidates,
        rerank_top_n=settings.rerank_top_n,
        max_chunks=settings.context_chunks,
        token_budget=settings.context_token_budget,
    )
    text: list[str] = []
    citations: list[Citation] = []
    stream = chat.answer_stream(
        sessionmaker, ai, request, params=params, web_results=settings.web_search_results
    )
    async with aclosing(stream):
        async for event in stream:
            if event.event == "token":
                text.append(event.data["text"])
            elif event.event == "citations":
                citations = [Citation.model_validate(c) for c in event.data["citations"]]
            elif event.event == "error":
                code = event.data.get("code")
                raise AppError(
                    event.data["message"],
                    code=code or "answer_failed",
                    status_code=400 if code else 502,
                )
            elif event.event == "done":
                # Follow-up suggestions come after `done`; the API doesn't wait for them.
                return AskOut(
                    answer=tidy_dashes(normalize_markers("".join(text).strip())),
                    citations=citations,
                    conversation_id=conversation_id,
                    message_id=uuid.UUID(event.data["message_id"]),
                    model=event.data["model"],
                )
    raise AppError("The answer ended unexpectedly.", code="answer_failed", status_code=502)
