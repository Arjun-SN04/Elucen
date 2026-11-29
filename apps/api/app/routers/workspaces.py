from typing import Annotated

from fastapi import APIRouter, Query, status

from app.core.deps import AdminCtx, AIDep, CurrentUser, OwnerCtx, SessionDep, ViewerCtx
from app.db.models import Role
from app.schemas.common import Page
from app.schemas.workspace import (
    OwnershipTransfer,
    WorkspaceCreate,
    WorkspaceOut,
    WorkspaceUpdate,
    WorkspaceUsage,
)
from app.services import workspaces as svc
from app.services.pagination import DEFAULT_LIMIT, MAX_LIMIT
from app.services.users import sync_profile

router = APIRouter(prefix="/workspaces", tags=["workspaces"])

Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]


@router.get("", operation_id="listWorkspaces")
async def list_workspaces(
    user: CurrentUser, session: SessionDep, ai: AIDep, cursor: str | None = None, limit: Limit = DEFAULT_LIMIT
) -> Page[WorkspaceOut]:
    items, next_cursor = await svc.list_workspaces(session, user.id, cursor=cursor, limit=limit)
    web = ai.web is not None
    return Page(
        items=[WorkspaceOut.build(i.workspace, i.role, web_search_available=web) for i in items],
        next_cursor=next_cursor,
    )


@router.post("", status_code=status.HTTP_201_CREATED, operation_id="createWorkspace")
async def create_workspace(body: WorkspaceCreate, user: CurrentUser, session: SessionDep) -> WorkspaceOut:
    await sync_profile(session, user)
    workspace = await svc.create_workspace(session, user, name=body.name, icon=body.icon)
    await session.commit()
    return WorkspaceOut.build(workspace, Role.owner)


@router.get("/{workspace_id}", operation_id="getWorkspace")
async def get_workspace(ctx: ViewerCtx, ai: AIDep) -> WorkspaceOut:
    return WorkspaceOut.build(ctx.workspace, ctx.role, web_search_available=ai.web is not None)


@router.patch("/{workspace_id}", operation_id="updateWorkspace")
async def update_workspace(
    body: WorkspaceUpdate, ctx: AdminCtx, session: SessionDep, ai: AIDep
) -> WorkspaceOut:
    workspace = await svc.update_workspace(
        session,
        ctx.workspace,
        name=body.name,
        icon=body.icon or None,
        slug=body.slug,
        clear_icon="icon" in body.model_fields_set and not body.icon,
        description=body.description,
        starter_questions=body.starter_questions,
        answer_settings=body.answer_settings.model_dump() if body.answer_settings else None,
    )
    await session.commit()
    return WorkspaceOut.build(workspace, ctx.role, web_search_available=ai.web is not None)


@router.get("/{workspace_id}/usage", operation_id="getWorkspaceUsage")
async def get_usage(ctx: ViewerCtx, session: SessionDep) -> WorkspaceUsage:
    """Sources, passages, storage, conversations, members and this month's AI usage."""
    return WorkspaceUsage.model_validate(await svc.usage(session, ctx.workspace.id), from_attributes=True)


@router.post("/{workspace_id}/transfer-ownership", operation_id="transferOwnership")
async def transfer_ownership(
    body: OwnershipTransfer, ctx: OwnerCtx, session: SessionDep, ai: AIDep
) -> WorkspaceOut:
    """Make another member the owner. The current owner becomes an admin."""
    role = await svc.transfer_ownership(
        session, ctx.workspace, actor_id=ctx.user.id, new_owner_id=body.user_id
    )
    await session.commit()
    return WorkspaceOut.build(ctx.workspace, role, web_search_available=ai.web is not None)


@router.delete("/{workspace_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="deleteWorkspace")
async def delete_workspace(ctx: OwnerCtx, session: SessionDep) -> None:
    await svc.delete_workspace(session, ctx.workspace)
    await session.commit()
