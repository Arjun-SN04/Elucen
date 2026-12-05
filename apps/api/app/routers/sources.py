import uuid
from collections.abc import AsyncIterable, AsyncIterator
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Query, Request, status
from fastapi.sse import EventSourceResponse, ServerSentEvent

from app.core.deps import (
    AIBudget,
    AIDep,
    EditorCtx,
    EventBusDep,
    JobQueueDep,
    SessionDep,
    SettingsDep,
    StorageDep,
    ViewerCtx,
)
from app.core.errors import AppError
from app.db.models import SourceStatus, SourceType
from app.rag.parsing.web import ensure_public_url
from app.rag.types import ParseError
from app.schemas.common import Page
from app.schemas.source import (
    ChunkOut,
    DriveImportFailure,
    DriveImportIn,
    DriveImportOut,
    FileSourceCreate,
    FileUrlOut,
    SourceCreate,
    SourceOut,
    SourceTextOut,
    SourceUpdate,
    SuggestedQuestionsOut,
    TagCount,
    UploadUrlOut,
    UploadUrlRequest,
)
from app.services import gdrive, plans
from app.services import sources as svc
from app.services.pagination import DEFAULT_LIMIT, MAX_LIMIT

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["sources"])

Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]

# How long to wait for an event before checking whether the client has gone away.
EVENTS_POLL_SECONDS = 10.0


@router.post("/sources/upload-url", operation_id="createSourceUploadUrl")
async def create_upload_url(
    body: UploadUrlRequest, ctx: EditorCtx, session: SessionDep, storage: StorageDep, settings: SettingsDep
) -> UploadUrlOut:
    """A presigned PUT URL for uploading a file straight to storage. Register it afterwards with
    `POST /sources`."""
    await plans.require_source_room(session, ctx.workspace, new_bytes=body.size_bytes)
    ticket = await svc.create_upload(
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


@router.post("/sources", status_code=status.HTTP_201_CREATED, operation_id="createSource")
async def create_source(
    body: SourceCreate,
    ctx: EditorCtx,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
    jobs: JobQueueDep,
) -> SourceOut:
    """Register an uploaded file, a web page or a YouTube video, and start processing it."""
    await plans.require_source_room(session, ctx.workspace)
    if isinstance(body, FileSourceCreate):
        source = await svc.register_file(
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
        source = await svc.register_link(session, ctx.workspace, ctx.user.id, url=url, title=body.title)
    await session.commit()
    jobs.enqueue_ingest(source.id)
    return SourceOut.build(source)


async def drive_http() -> AsyncIterator[httpx.AsyncClient]:
    async with gdrive.new_client() as client:
        yield client


@router.post(
    "/sources/google-drive", status_code=status.HTTP_201_CREATED, operation_id="importFromGoogleDrive"
)
async def import_from_google_drive(
    body: DriveImportIn,
    ctx: EditorCtx,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
    jobs: JobQueueDep,
    client: Annotated[httpx.AsyncClient, Depends(drive_http)],
) -> DriveImportOut:
    """Import files picked in Google Drive. Google Docs, Sheets and Slides become Word, Excel and
    PowerPoint files. The access token is used once and not stored."""
    await plans.require_source_room(session, ctx.workspace)
    created, failed = await gdrive.import_files(
        session,
        storage,
        client,
        ctx.workspace,
        ctx.user.id,
        access_token=body.access_token,
        file_ids=body.file_ids,
        max_bytes=settings.max_upload_bytes,
    )
    await session.commit()
    for source in created:
        jobs.enqueue_ingest(source.id)
    return DriveImportOut(
        sources=[SourceOut.build(s) for s in created],
        failed=[DriveImportFailure(file_id=f.file_id, name=f.name, error=f.error) for f in failed],
    )


@router.get("/sources", operation_id="listSources")
async def list_sources(
    ctx: ViewerCtx,
    session: SessionDep,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
    status: SourceStatus | None = None,
    type: SourceType | None = None,
    tag: Annotated[str | None, Query(max_length=32)] = None,
) -> Page[SourceOut]:
    items, next_cursor = await svc.list_sources(
        session, ctx.workspace.id, cursor=cursor, limit=limit, status=status, source_type=type, tag=tag
    )
    return Page(items=[SourceOut.build(s) for s in items], next_cursor=next_cursor)


@router.get("/sources/{source_id}", operation_id="getSource")
async def get_source(source_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> SourceOut:
    return SourceOut.build(await svc.get_source(session, ctx.workspace.id, source_id))


@router.patch("/sources/{source_id}", operation_id="updateSource")
async def update_source(
    source_id: uuid.UUID, body: SourceUpdate, ctx: EditorCtx, session: SessionDep
) -> SourceOut:
    """Rename a source or set its tags."""
    source = await svc.update_source(session, ctx.workspace.id, source_id, title=body.title, tags=body.tags)
    await session.commit()
    return SourceOut.build(source)


@router.get("/source-tags", operation_id="listSourceTags")
async def list_tags(ctx: ViewerCtx, session: SessionDep) -> list[TagCount]:
    """Tags in use in this workspace, most used first."""
    return [TagCount(tag=t, count=n) for t, n in await svc.tag_counts(session, ctx.workspace.id)]


@router.post("/sources/{source_id}/refresh", operation_id="refreshSource")
async def refresh_source(
    source_id: uuid.UUID, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep
) -> SourceOut:
    """Fetch a web page or YouTube video again and re-index it if it changed."""
    source = await svc.refresh_source(session, ctx.workspace.id, source_id)
    await session.commit()
    jobs.enqueue_ingest(source.id)
    return SourceOut.build(source)


@router.post("/sources/{source_id}/summary", operation_id="summarizeSource", dependencies=[AIBudget])
async def summarize_source(source_id: uuid.UUID, ctx: EditorCtx, session: SessionDep, ai: AIDep) -> SourceOut:
    """Write a fresh AI summary for a ready source."""
    source = await svc.summarize_source(session, ai.fast, ctx.workspace.id, source_id)
    await session.commit()
    return SourceOut.build(source)


@router.delete("/sources/{source_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="deleteSource")
async def delete_source(
    source_id: uuid.UUID, ctx: EditorCtx, session: SessionDep, storage: StorageDep
) -> None:
    await svc.archive_source(session, storage, ctx.workspace.id, source_id)
    await session.commit()


@router.post("/sources/{source_id}/retry", operation_id="retrySource")
async def retry_source(
    source_id: uuid.UUID, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep
) -> SourceOut:
    source = await svc.retry_source(session, ctx.workspace.id, source_id)
    await session.commit()
    jobs.enqueue_ingest(source.id)
    return SourceOut.build(source)


@router.get("/sources/{source_id}/chunks", operation_id="listSourceChunks")
async def list_chunks(
    source_id: uuid.UUID,
    ctx: ViewerCtx,
    session: SessionDep,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
) -> Page[ChunkOut]:
    items, next_cursor = await svc.list_chunks(
        session, ctx.workspace.id, source_id, cursor=cursor, limit=limit
    )
    return Page(items=[ChunkOut.model_validate(c) for c in items], next_cursor=next_cursor)


@router.get("/sources/{source_id}/text", operation_id="getSourceText")
async def get_source_text(source_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> SourceTextOut:
    """The full extracted text; chunk locators' char_start/char_end index into it."""
    text = await svc.get_source_text(session, ctx.workspace.id, source_id)
    return SourceTextOut(text=text or "")


@router.get("/sources/{source_id}/file-url", operation_id="getSourceFileUrl")
async def get_source_file_url(
    source_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep, storage: StorageDep, settings: SettingsDep
) -> FileUrlOut:
    """A short-lived download URL for an uploaded file (used by the PDF viewer)."""
    source = await svc.get_source(session, ctx.workspace.id, source_id)
    if not source.storage_key:
        raise AppError("This source has no file.", code="no_file", status_code=404)
    filename = str((source.metadata_ or {}).get("filename") or source.title)
    url = await storage.presigned_get(source.storage_key, filename=filename)
    return FileUrlOut(url=url, expires_in=settings.presigned_url_ttl_seconds)


@router.get("/suggested-questions", operation_id="listSuggestedQuestions")
async def suggested_questions(ctx: ViewerCtx, session: SessionDep) -> SuggestedQuestionsOut:
    """Starter questions generated from recently added sources."""
    items = await svc.suggested_questions(session, ctx.workspace.id)
    return SuggestedQuestionsOut.model_validate({"items": items})


@router.get("/events", response_class=EventSourceResponse, operation_id="streamWorkspaceEvents")
async def stream_events(
    ctx: ViewerCtx, events: EventBusDep, request: Request
) -> AsyncIterable[ServerSentEvent]:
    """Server-sent events with source processing progress (`event: source`)."""
    async with events.subscribe(ctx.workspace.id) as subscription:
        yield ServerSentEvent(event="ready", data={"workspace_id": str(ctx.workspace.id)})
        while not await request.is_disconnected():
            event = await subscription.next(wait_seconds=EVENTS_POLL_SECONDS)
            if event is not None:
                yield ServerSentEvent(event=str(event.get("type", "message")), data=event)
