"""Answer-quality evaluation (admins): eval sets and their questions, runs, and their scores."""

import uuid

from fastapi import APIRouter, status

from app.core.deps import AdminCtx, AIBudget, AIDep, JobQueueDep, SessionDep, SettingsDep
from app.db.models import EvalRun, EvalSet
from app.schemas.evals import (
    EvalCaseOut,
    EvalCasesIn,
    EvalCaseUpdate,
    EvalRunCreate,
    EvalRunOut,
    EvalRunSummary,
    EvalSetCreate,
    EvalSetDetail,
    EvalSetOut,
    EvalSetUpdate,
)
from app.services import evals as svc

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["evals"])


def _summary(run: EvalRun) -> EvalRunSummary:
    return EvalRunSummary.model_validate(run)


def _set_out(eval_set: EvalSet, case_count: int, latest: EvalRun | None) -> EvalSetOut:
    return EvalSetOut(
        id=eval_set.id,
        name=eval_set.name,
        description=eval_set.description,
        case_count=case_count,
        latest_run=_summary(latest) if latest else None,
        created_at=eval_set.created_at,
        updated_at=eval_set.updated_at,
    )


async def _detail(session: SessionDep, eval_set: EvalSet) -> EvalSetDetail:
    cases = await svc.list_cases(session, eval_set.id)
    runs = await svc.list_runs(session, eval_set.id)
    base = _set_out(eval_set, len(cases), runs[0] if runs else None)
    return EvalSetDetail(**base.model_dump(), cases=[EvalCaseOut.model_validate(c) for c in cases])


@router.get("/eval-sets", operation_id="listEvalSets")
async def list_eval_sets(ctx: AdminCtx, session: SessionDep) -> list[EvalSetOut]:
    return [_set_out(s, n, r) for s, n, r in await svc.list_sets(session, ctx.workspace.id)]


@router.post("/eval-sets", status_code=status.HTTP_201_CREATED, operation_id="createEvalSet")
async def create_eval_set(body: EvalSetCreate, ctx: AdminCtx, session: SessionDep) -> EvalSetDetail:
    eval_set = EvalSet(
        workspace_id=ctx.workspace.id, created_by=ctx.user.id, name=body.name, description=body.description
    )
    session.add(eval_set)
    await session.commit()
    await session.refresh(eval_set)
    return await _detail(session, eval_set)


@router.get("/eval-sets/{set_id}", operation_id="getEvalSet")
async def get_eval_set(set_id: uuid.UUID, ctx: AdminCtx, session: SessionDep) -> EvalSetDetail:
    return await _detail(session, await svc.get_set(session, ctx.workspace.id, set_id))


@router.patch("/eval-sets/{set_id}", operation_id="updateEvalSet")
async def update_eval_set(
    set_id: uuid.UUID, body: EvalSetUpdate, ctx: AdminCtx, session: SessionDep
) -> EvalSetDetail:
    eval_set = await svc.get_set(session, ctx.workspace.id, set_id)
    if body.name is not None:
        eval_set.name = body.name
    if body.description is not None:
        eval_set.description = body.description
    await session.commit()
    await session.refresh(eval_set)
    return await _detail(session, eval_set)


@router.delete("/eval-sets/{set_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="deleteEvalSet")
async def delete_eval_set(set_id: uuid.UUID, ctx: AdminCtx, session: SessionDep) -> None:
    await session.delete(await svc.get_set(session, ctx.workspace.id, set_id))
    await session.commit()


@router.post("/eval-sets/{set_id}/cases", status_code=status.HTTP_201_CREATED, operation_id="addEvalCases")
async def add_eval_cases(
    set_id: uuid.UUID, body: EvalCasesIn, ctx: AdminCtx, session: SessionDep
) -> list[EvalCaseOut]:
    eval_set = await svc.get_set(session, ctx.workspace.id, set_id)
    cases = await svc.add_cases(
        session, eval_set, [(c.question, c.reference, c.source_ids) for c in body.cases]
    )
    await session.commit()
    return [EvalCaseOut.model_validate(c) for c in cases]


@router.patch("/eval-cases/{case_id}", operation_id="updateEvalCase")
async def update_eval_case(
    case_id: uuid.UUID, body: EvalCaseUpdate, ctx: AdminCtx, session: SessionDep
) -> EvalCaseOut:
    case = await svc.get_case(session, ctx.workspace.id, case_id)
    if body.question is not None:
        case.question = body.question
    if "reference" in body.model_fields_set:
        case.reference = body.reference or None
    await session.commit()
    await session.refresh(case)
    return EvalCaseOut.model_validate(case)


@router.delete("/eval-cases/{case_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="deleteEvalCase")
async def delete_eval_case(case_id: uuid.UUID, ctx: AdminCtx, session: SessionDep) -> None:
    await session.delete(await svc.get_case(session, ctx.workspace.id, case_id))
    await session.commit()


@router.post(
    "/eval-sets/{set_id}/runs",
    status_code=status.HTTP_201_CREATED,
    operation_id="startEvalRun",
    dependencies=[AIBudget],
)
async def start_eval_run(
    set_id: uuid.UUID,
    ctx: AdminCtx,
    session: SessionDep,
    settings: SettingsDep,
    jobs: JobQueueDep,
    ai: AIDep,
    body: EvalRunCreate | None = None,
) -> EvalRunSummary:
    """Answer and score every question in the background. Watch `eval` workspace events."""
    eval_set = await svc.get_set(session, ctx.workspace.id, set_id)
    models = svc.chat_models(ai.chat)
    config = {
        "model": models[0],
        "fallbacks": models[1:],
        "scorer": "fake" if models[0].startswith("fake/") else "ragas",
        "embedding_model": ai.embedder.model,
        "reranker": settings.rerank_model if settings.cohere_api_key else None,
        "retrieval": {
            "candidates": settings.retrieval_candidates,
            "rerank_top_n": settings.rerank_top_n,
            "context_chunks": settings.context_chunks,
            "context_token_budget": settings.context_token_budget,
        },
    }
    run = await svc.start_run(session, eval_set, ctx.user.id, label=body.label if body else "", config=config)
    await session.commit()
    await session.refresh(run)
    jobs.enqueue_eval(run.id)
    return _summary(run)


@router.get("/eval-sets/{set_id}/runs", operation_id="listEvalRuns")
async def list_eval_runs(set_id: uuid.UUID, ctx: AdminCtx, session: SessionDep) -> list[EvalRunSummary]:
    eval_set = await svc.get_set(session, ctx.workspace.id, set_id)
    return [_summary(r) for r in await svc.list_runs(session, eval_set.id)]


@router.get("/eval-runs/{run_id}", operation_id="getEvalRun")
async def get_eval_run(run_id: uuid.UUID, ctx: AdminCtx, session: SessionDep) -> EvalRunOut:
    return EvalRunOut.model_validate(await svc.get_run(session, ctx.workspace.id, run_id))
