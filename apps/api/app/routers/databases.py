import uuid
from datetime import date

from fastapi import APIRouter, status

from app.core.deps import (
    AIBudget,
    AIDep,
    EditorCtx,
    JobQueueDep,
    RateLimiterDep,
    SessionDep,
    SettingsDep,
    ViewerCtx,
)
from app.core.errors import AppError
from app.core.jobs import JobQueue
from app.core.ratelimit import enforce
from app.db.models import UsageEvent, UsageKind
from app.llm.client import LLMError, StreamResult
from app.schemas.database import (
    AskIn,
    AskOut,
    DatabaseCreate,
    DatabaseOut,
    FillIn,
    FillOut,
    PropertyCreate,
    PropertyMove,
    PropertyOut,
    PropertyUpdate,
    RowCreate,
    RowOut,
    RowQueryIn,
    RowsOut,
    RowUpdate,
    TemplateOut,
    ViewCreate,
    ViewOut,
    ViewUpdate,
)
from app.schemas.page import PageOut, PageRef
from app.services import databases as svc
from app.services import db_ai, plans
from app.services import pages as page_svc
from app.services.db_templates import TEMPLATES

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["databases"])

# Refresh AI columns this long after a row changes, so a burst of edits costs one run.
AI_REFRESH_DELAY_SECONDS = 30


def _database_out(db: svc.Database) -> DatabaseOut:
    return DatabaseOut(
        page=PageOut.build(db.page),
        properties=[PropertyOut.build(p) for p in db.properties],
        views=[ViewOut.build(v) for v in db.views],
    )


def _row_out(data: svc.RowData) -> RowOut:
    return RowOut(
        id=data.page.id,
        title=data.page.title,
        icon=data.page.icon,
        position=data.page.position,
        values=data.row.values,
        ai_errors={
            k: v["error"] for k, v in data.row.ai_meta.items() if isinstance(v, dict) and v.get("error")
        },
        created_by=data.page.created_by,
        created_at=data.page.created_at,
        updated_at=data.page.updated_at,
    )


async def _rows_out(
    session: SessionDep, db: svc.Database, rows: list[svc.RowData], viewer_id: str
) -> RowsOut:
    refs = await svc.relation_titles(session, db, rows, viewer_id)
    return RowsOut(rows=[_row_out(r) for r in rows], pages={k: PageRef.build(p) for k, p in refs.items()})


def _usage(ctx: ViewerCtx, result: StreamResult) -> UsageEvent:
    return UsageEvent(
        workspace_id=ctx.workspace.id,
        user_id=ctx.user.id,
        kind=UsageKind.chat,
        model=result.model,
        tokens_in=result.tokens_in,
        tokens_out=result.tokens_out,
    )


def enqueue_refresh(jobs: JobQueue, targets: list[uuid.UUID], row_id: uuid.UUID) -> None:
    for property_id in targets:
        jobs.enqueue_ai_fill(property_id, row_ids=[row_id], delay_seconds=AI_REFRESH_DELAY_SECONDS)


# ---------------------------------------------------------------------------- databases


@router.get("/database-templates", operation_id="listDatabaseTemplates")
async def list_templates(ctx: ViewerCtx) -> list[TemplateOut]:
    return [
        TemplateOut(id=key, name=name, description=description, icon=spec.icon or "table")
        for key, (name, description, spec) in TEMPLATES.items()
    ]


@router.post("/databases", status_code=status.HTTP_201_CREATED, operation_id="createDatabase")
async def create_database(
    body: DatabaseCreate,
    ctx: EditorCtx,
    session: SessionDep,
    ai: AIDep,
    limiter: RateLimiterDep,
    settings: SettingsDep,
) -> DatabaseOut:
    """A new database: blank, from a built-in template, or designed by AI from a description."""
    if body.prompt:
        await enforce(limiter, f"chat:{ctx.user.id}", limit=settings.chat_rate_limit_per_minute)
        await plans.require_ai_tokens(session, ctx.workspace)
        try:
            spec, usage = await db_ai.design(ai.chat, body.prompt)
        except LLMError as exc:
            raise AppError(str(exc), status_code=503, code="ai_unavailable") from exc
        session.add(_usage(ctx, usage))
    else:
        template = TEMPLATES.get(body.template or "blank")
        if template is None:
            raise AppError("Unknown template.", code="unknown_template")
        spec = template[2]
    db = await svc.create_from_spec(
        session, ctx.workspace.id, ctx.user.id, parent_id=body.parent_id, spec=spec, title=body.title or None
    )
    await session.commit()
    return _database_out(db)


@router.get("/databases/{database_id}", operation_id="getDatabase")
async def get_database(database_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> DatabaseOut:
    return _database_out(
        await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    )


# ---------------------------------------------------------------------------- properties


@router.post(
    "/databases/{database_id}/properties",
    status_code=status.HTTP_201_CREATED,
    operation_id="addDatabaseProperty",
)
async def add_property(
    database_id: uuid.UUID, body: PropertyCreate, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep
) -> PropertyOut:
    """Add a column. A new AI column starts filling in right away."""
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    prop = await svc.add_property(
        session,
        db,
        ctx.user.id,
        name=body.name,
        type_=body.type,
        config=body.config.model_dump(exclude_none=True, mode="json"),
        after_id=body.after_id,
    )
    total = 0
    if prop.type == "ai":
        total = await db_ai.start_fill(session, await svc.load(session, db.page), prop, only_missing=True)
    await session.commit()
    if total:
        jobs.enqueue_ai_fill(prop.id)
    return PropertyOut.build(prop)


@router.patch("/databases/{database_id}/properties/{property_id}", operation_id="updateDatabaseProperty")
async def update_property(
    database_id: uuid.UUID, property_id: uuid.UUID, body: PropertyUpdate, ctx: EditorCtx, session: SessionDep
) -> PropertyOut:
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    prop = await svc.update_property(
        session,
        db,
        svc.get_property(db, property_id),
        ctx.user.id,
        name=body.name,
        type_=body.type,
        config=body.config.model_dump(exclude_none=True, mode="json") if body.config else None,
    )
    await session.commit()
    return PropertyOut.build(prop)


@router.post("/databases/{database_id}/properties/{property_id}/move", operation_id="moveDatabaseProperty")
async def move_property(
    database_id: uuid.UUID, property_id: uuid.UUID, body: PropertyMove, ctx: EditorCtx, session: SessionDep
) -> PropertyOut:
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    prop = svc.get_property(db, property_id)
    await svc.move_property(db, prop, after_id=body.after_id, before_id=body.before_id)
    await session.commit()
    return PropertyOut.build(prop)


@router.delete(
    "/databases/{database_id}/properties/{property_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteDatabaseProperty",
)
async def delete_property(
    database_id: uuid.UUID, property_id: uuid.UUID, ctx: EditorCtx, session: SessionDep
) -> None:
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    await svc.delete_property(session, db, svc.get_property(db, property_id))
    await session.commit()


@router.post(
    "/databases/{database_id}/properties/{property_id}/fill",
    operation_id="fillAIColumn",
    dependencies=[AIBudget],
)
async def fill_ai_column(
    database_id: uuid.UUID,
    property_id: uuid.UUID,
    body: FillIn,
    ctx: EditorCtx,
    session: SessionDep,
    jobs: JobQueueDep,
) -> FillOut:
    """Fill an AI column in the background. Progress arrives on the workspace event stream
    (`event: database`)."""
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    prop = svc.get_property(db, property_id)
    total = await db_ai.start_fill(session, db, prop, only_missing=body.only_missing)
    await session.commit()
    if total:
        jobs.enqueue_ai_fill(prop.id, force=not body.only_missing)
    else:
        prop.config = {**prop.config, "run": {**prop.config["run"], "status": "done"}}
        await session.commit()
    return FillOut(total=total)


# ---------------------------------------------------------------------------- views


@router.post(
    "/databases/{database_id}/views", status_code=status.HTTP_201_CREATED, operation_id="addDatabaseView"
)
async def add_view(database_id: uuid.UUID, body: ViewCreate, ctx: EditorCtx, session: SessionDep) -> ViewOut:
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    view = await svc.add_view(
        session, db, name=body.name, type_=body.type, config=body.config.model_dump(mode="json")
    )
    await session.commit()
    return ViewOut.build(view)


@router.patch("/databases/{database_id}/views/{view_id}", operation_id="updateDatabaseView")
async def update_view(
    database_id: uuid.UUID, view_id: uuid.UUID, body: ViewUpdate, ctx: EditorCtx, session: SessionDep
) -> ViewOut:
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    view = await svc.update_view(
        session,
        db,
        svc.get_view(db, view_id),
        name=body.name,
        type_=body.type,
        config=body.config.model_dump(mode="json") if body.config else None,
    )
    await session.commit()
    return ViewOut.build(view)


@router.delete(
    "/databases/{database_id}/views/{view_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteDatabaseView",
)
async def delete_view(
    database_id: uuid.UUID, view_id: uuid.UUID, ctx: EditorCtx, session: SessionDep
) -> None:
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    await svc.delete_view(session, db, svc.get_view(db, view_id))
    await session.commit()


# ---------------------------------------------------------------------------- rows


@router.post("/databases/{database_id}/query", operation_id="queryDatabase")
async def query_database(
    database_id: uuid.UUID, body: RowQueryIn, ctx: ViewerCtx, session: SessionDep
) -> RowsOut:
    """Rows matching a filter, in the given order (a view's config, or an unsaved one)."""
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    rows = await svc.query_rows(session, db, ctx.user.id, body.query, today=body.today)
    return await _rows_out(session, db, rows, ctx.user.id)


@router.post("/databases/{database_id}/ask", operation_id="askDatabase", dependencies=[AIBudget])
async def ask_database(
    database_id: uuid.UUID,
    body: AskIn,
    ctx: ViewerCtx,
    session: SessionDep,
    ai: AIDep,
    limiter: RateLimiterDep,
    settings: SettingsDep,
) -> AskOut:
    """A question in plain words, turned by the model into a filter and sort (checked against
    the database's properties; no SQL is generated), and the matching rows."""
    await enforce(limiter, f"chat:{ctx.user.id}", limit=settings.chat_rate_limit_per_minute)
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    today = body.today or date.today()
    try:
        result = await db_ai.ask(ai.fast, db, body.question, today)
    except LLMError as exc:
        raise AppError(str(exc), status_code=503, code="ai_unavailable") from exc
    session.add(_usage(ctx, result.usage))
    rows = await svc.query_rows(session, db, ctx.user.id, result.query, today=today)
    out = AskOut(
        query=result.query,
        explanation=result.explanation,
        rows=await _rows_out(session, db, rows, ctx.user.id),
    )
    await session.commit()
    return out


@router.post(
    "/databases/{database_id}/rows", status_code=status.HTTP_201_CREATED, operation_id="createDatabaseRow"
)
async def create_row(
    database_id: uuid.UUID, body: RowCreate, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep
) -> RowOut:
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    data = await svc.create_row(
        session, db, ctx.user.id, title=body.title, icon=body.icon, values=body.values
    )
    targets = await db_ai.refresh_targets(session, data.page)
    await session.commit()
    enqueue_refresh(jobs, targets, data.page.id)
    return _row_out(data)


@router.get("/databases/{database_id}/rows/{row_id}", operation_id="getDatabaseRow")
async def get_row(database_id: uuid.UUID, row_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> RowsOut:
    """One row with the titles of the pages it links to (for the row page's property panel)."""
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    data = await svc.get_row(session, db, row_id, viewer_id=ctx.user.id)
    return await _rows_out(session, db, [data], ctx.user.id)


@router.patch("/databases/{database_id}/rows/{row_id}", operation_id="updateDatabaseRow")
async def update_row(
    database_id: uuid.UUID,
    row_id: uuid.UUID,
    body: RowUpdate,
    ctx: EditorCtx,
    session: SessionDep,
    jobs: JobQueueDep,
) -> RowOut:
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    data = await svc.get_row(session, db, row_id, viewer_id=ctx.user.id)
    changed = await svc.update_row(
        session,
        db,
        data,
        ctx.user.id,
        title=body.title,
        values=body.values,
        after_id=body.after_id,
        before_id=body.before_id,
    )
    targets = await db_ai.refresh_targets(session, data.page) if changed else []
    source = await page_svc.queue_index(session, data.page) if changed else None
    await session.commit()
    enqueue_refresh(jobs, targets, data.page.id)
    if source is not None:
        jobs.enqueue_ingest(source.id, delay_seconds=20)
    return _row_out(data)


@router.delete(
    "/databases/{database_id}/rows/{row_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteDatabaseRow",
)
async def delete_row(database_id: uuid.UUID, row_id: uuid.UUID, ctx: EditorCtx, session: SessionDep) -> None:
    """Move a row to the trash (it can be restored from there, like any page)."""
    db = await svc.get_database(session, ctx.workspace.id, database_id, viewer_id=ctx.user.id)
    data = await svc.get_row(session, db, row_id, viewer_id=ctx.user.id)
    await page_svc.archive_page(session, data.page)
    await session.commit()
