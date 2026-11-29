from typing import Annotated

from fastapi import APIRouter, Query, status

from app.core.deps import AdminCtx, CurrentUser, OwnerCtx, SessionDep, ViewerCtx
from app.db.models import Role
from app.schemas.common import Page
from app.schemas.workspace import WorkspaceCreate, WorkspaceOut, WorkspaceUpdate
from app.services import workspaces as svc
from app.services.pagination import DEFAULT_LIMIT, MAX_LIMIT
from app.services.users import sync_profile

router = APIRouter(prefix="/workspaces", tags=["workspaces"])

Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]


@router.get("", operation_id="listWorkspaces")
async def list_workspaces(
    user: CurrentUser, session: SessionDep, cursor: str | None = None, limit: Limit = DEFAULT_LIMIT
) -> Page[WorkspaceOut]:
    items, next_cursor = await svc.list_workspaces(session, user.id, cursor=cursor, limit=limit)
    return Page(items=[WorkspaceOut.build(i.workspace, i.role) for i in items], next_cursor=next_cursor)


@router.post("", status_code=status.HTTP_201_CREATED, operation_id="createWorkspace")
async def create_workspace(body: WorkspaceCreate, user: CurrentUser, session: SessionDep) -> WorkspaceOut:
    await sync_profile(session, user)
    workspace = await svc.create_workspace(session, user, name=body.name, icon=body.icon)
    await session.commit()
    return WorkspaceOut.build(workspace, Role.owner)


@router.get("/{workspace_id}", operation_id="getWorkspace")
async def get_workspace(ctx: ViewerCtx) -> WorkspaceOut:
    return WorkspaceOut.build(ctx.workspace, ctx.role)


@router.patch("/{workspace_id}", operation_id="updateWorkspace")
async def update_workspace(body: WorkspaceUpdate, ctx: AdminCtx, session: SessionDep) -> WorkspaceOut:
    workspace = await svc.update_workspace(
        session,
        ctx.workspace,
        name=body.name,
        icon=body.icon or None,
        slug=body.slug,
        clear_icon="icon" in body.model_fields_set and not body.icon,
    )
    await session.commit()
    return WorkspaceOut.build(workspace, ctx.role)


@router.delete("/{workspace_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="deleteWorkspace")
async def delete_workspace(ctx: OwnerCtx, session: SessionDep) -> None:
    await svc.delete_workspace(session, ctx.workspace)
    await session.commit()
