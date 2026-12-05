"""Research runs, audio overviews and study sets. Creating one queues a worker job; progress
arrives on the workspace event stream (`agent` and `studio` events)."""

import uuid

from fastapi import APIRouter, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import (
    AIBudget,
    EditorCtx,
    EventBusDep,
    JobQueueDep,
    RateLimiterDep,
    SessionDep,
    SettingsDep,
    StorageDep,
    ViewerCtx,
    WorkspaceContext,
)
from app.core.errors import AppError, Forbidden, NotFound
from app.core.ratelimit import enforce
from app.db.base import utcnow
from app.db.models import AgentRun, AgentStep, AudioOverview, Role, StudySet
from app.schemas.studio import (
    AudioCreate,
    AudioDetail,
    AudioOut,
    PracticeResult,
    ResearchCreate,
    RunDetail,
    RunLimits,
    RunOut,
    ScriptLineOut,
    StepOut,
    StudyCreate,
    StudyDetail,
    StudyItem,
    StudyOut,
)
from app.services import research
from app.services.studio_sources import check_sources

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["studio"])

CREATE_PER_MINUTE = 10
LIST_LIMIT = 50

type Owned = AgentRun | AudioOverview | StudySet


async def _get[T: (AgentRun, AudioOverview, StudySet)](
    session: AsyncSession, model: type[T], workspace_id: uuid.UUID, id_: uuid.UUID, what: str
) -> T:
    row = await session.get(model, id_)
    if row is None or row.workspace_id != workspace_id:
        raise NotFound(f"That {what} doesn't exist.")
    return row


def _can_manage(ctx: WorkspaceContext, row: Owned) -> None:
    if row.created_by != ctx.user.id and not ctx.role.at_least(Role.admin):
        raise Forbidden("Only the person who made this, or an admin, can do that.")


async def _limit(limiter: RateLimiterDep, ctx: WorkspaceContext) -> None:
    await enforce(limiter, f"studio:{ctx.user.id}", limit=CREATE_PER_MINUTE)


# ---------------------------------------------------------------------------- research


@router.post("/research", response_model=RunOut, status_code=status.HTTP_201_CREATED, dependencies=[AIBudget])
async def start_research(
    body: ResearchCreate, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep, limiter: RateLimiterDep
) -> RunOut:
    await _limit(limiter, ctx)
    run = await research.create_run(session, ctx.workspace.id, ctx.user.id, body.goal, body.use_web)
    await session.commit()
    jobs.enqueue_research(run.id)
    return RunOut.build(run)


@router.get("/research", response_model=list[RunOut])
async def list_research(ctx: ViewerCtx, session: SessionDep) -> list[RunOut]:
    rows = await session.scalars(
        select(AgentRun)
        .where(AgentRun.workspace_id == ctx.workspace.id)
        .order_by(AgentRun.created_at.desc())
        .limit(LIST_LIMIT)
    )
    return [RunOut.build(r) for r in rows.all()]


@router.get("/research/{run_id}", response_model=RunDetail)
async def get_research(
    run_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep, settings: SettingsDep
) -> RunDetail:
    run = await _get(session, AgentRun, ctx.workspace.id, run_id, "research run")
    steps = await session.scalars(
        select(AgentStep).where(AgentStep.run_id == run.id).order_by(AgentStep.ordinal)
    )
    return RunDetail(
        run=RunOut.build(run),
        steps=[StepOut.build(s) for s in steps.all()],
        limits=RunLimits(
            max_steps=settings.research_max_steps,
            token_budget=settings.research_token_budget,
            timeout_seconds=settings.research_timeout_seconds,
        ),
    )


@router.post("/research/{run_id}/cancel", response_model=RunOut)
async def cancel_research(
    run_id: uuid.UUID, ctx: EditorCtx, session: SessionDep, events: EventBusDep
) -> RunOut:
    run = await _get(session, AgentRun, ctx.workspace.id, run_id, "research run")
    _can_manage(ctx, run)
    if run.status not in research.ACTIVE:
        raise AppError("This run has already finished.", code="run_finished", status_code=409)
    run.status = "cancelled"
    run.finished_at = utcnow()
    await session.commit()
    await events.publish(ctx.workspace.id, {"type": "agent", "run_id": str(run.id), "status": "cancelled"})
    return RunOut.build(run)


@router.delete("/research/{run_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_research(run_id: uuid.UUID, ctx: EditorCtx, session: SessionDep) -> None:
    """Delete the run and its steps. The report page it wrote stays."""
    run = await _get(session, AgentRun, ctx.workspace.id, run_id, "research run")
    _can_manage(ctx, run)
    if run.status in research.ACTIVE:
        raise AppError("Cancel the run before deleting it.", code="run_active", status_code=409)
    await session.delete(run)
    await session.commit()


# ---------------------------------------------------------------------------- audio overviews


@router.post(
    "/audio-overviews", response_model=AudioOut, status_code=status.HTTP_201_CREATED, dependencies=[AIBudget]
)
async def create_audio(
    body: AudioCreate, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep, limiter: RateLimiterDep
) -> AudioOut:
    await _limit(limiter, ctx)
    ids = await check_sources(session, ctx.workspace.id, ctx.user.id, body.source_ids)
    row = AudioOverview(
        workspace_id=ctx.workspace.id, created_by=ctx.user.id, source_ids=ids, focus=body.focus
    )
    session.add(row)
    await session.commit()
    jobs.enqueue_audio(row.id)
    return AudioOut.build(row)


@router.get("/audio-overviews", response_model=list[AudioOut])
async def list_audio(ctx: ViewerCtx, session: SessionDep) -> list[AudioOut]:
    rows = await session.scalars(
        select(AudioOverview)
        .where(AudioOverview.workspace_id == ctx.workspace.id)
        .order_by(AudioOverview.created_at.desc())
        .limit(LIST_LIMIT)
    )
    return [AudioOut.build(r) for r in rows.all()]


@router.get("/audio-overviews/{overview_id}", response_model=AudioDetail)
async def get_audio(
    overview_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep, storage: StorageDep
) -> AudioDetail:
    row = await _get(session, AudioOverview, ctx.workspace.id, overview_id, "audio overview")
    url = None
    if row.status == "done" and row.storage_key:
        url = await storage.presigned_get(row.storage_key)
    return AudioDetail(
        **AudioOut.build(row).model_dump(),
        script=[ScriptLineOut.model_validate(line) for line in row.script],
        audio_url=url,
    )


@router.delete("/audio-overviews/{overview_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_audio(
    overview_id: uuid.UUID, ctx: EditorCtx, session: SessionDep, storage: StorageDep
) -> None:
    row = await _get(session, AudioOverview, ctx.workspace.id, overview_id, "audio overview")
    _can_manage(ctx, row)
    key = row.storage_key
    await session.delete(row)
    await session.commit()
    if key:
        await storage.delete(key)


# ---------------------------------------------------------------------------- study sets


@router.post(
    "/study-sets", response_model=StudyOut, status_code=status.HTTP_201_CREATED, dependencies=[AIBudget]
)
async def create_study_set(
    body: StudyCreate, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep, limiter: RateLimiterDep
) -> StudyOut:
    await _limit(limiter, ctx)
    ids = await check_sources(session, ctx.workspace.id, ctx.user.id, body.source_ids)
    row = StudySet(
        workspace_id=ctx.workspace.id,
        created_by=ctx.user.id,
        type=body.type,
        source_ids=ids,
        focus=body.focus,
    )
    session.add(row)
    await session.commit()
    jobs.enqueue_study(row.id, body.count)
    return StudyOut.build(row, ctx.user.id)


@router.get("/study-sets", response_model=list[StudyOut])
async def list_study_sets(ctx: ViewerCtx, session: SessionDep) -> list[StudyOut]:
    rows = await session.scalars(
        select(StudySet)
        .where(StudySet.workspace_id == ctx.workspace.id)
        .order_by(StudySet.created_at.desc())
        .limit(LIST_LIMIT)
    )
    return [StudyOut.build(r, ctx.user.id) for r in rows.all()]


@router.get("/study-sets/{set_id}", response_model=StudyDetail)
async def get_study_set(set_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> StudyDetail:
    row = await _get(session, StudySet, ctx.workspace.id, set_id, "study set")
    return StudyDetail(
        **StudyOut.build(row, ctx.user.id).model_dump(),
        items=[StudyItem.model_validate(i) for i in row.items],
    )


@router.post("/study-sets/{set_id}/practice", response_model=StudyOut)
async def record_practice(
    set_id: uuid.UUID, body: PracticeResult, ctx: ViewerCtx, session: SessionDep
) -> StudyOut:
    """Save a practice score (cards known, or questions right). Any member can practise."""
    row = await _get(session, StudySet, ctx.workspace.id, set_id, "study set")
    if body.score > len(row.items):
        raise AppError("The score can't be higher than the number of items.", code="invalid_score")
    mine = dict(row.progress.get(ctx.user.id) or {})
    mine["last"] = body.score
    mine["best"] = max(int(mine.get("best", 0)), body.score)
    mine["attempts"] = int(mine.get("attempts", 0)) + 1
    row.progress = {**row.progress, ctx.user.id: mine}
    await session.commit()
    return StudyOut.build(row, ctx.user.id)


@router.delete("/study-sets/{set_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_study_set(set_id: uuid.UUID, ctx: EditorCtx, session: SessionDep) -> None:
    row = await _get(session, StudySet, ctx.workspace.id, set_id, "study set")
    _can_manage(ctx, row)
    await session.delete(row)
    await session.commit()
