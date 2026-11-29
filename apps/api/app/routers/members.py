from typing import Annotated

from fastapi import APIRouter, Query, status

from app.core.deps import AdminCtx, SessionDep, ViewerCtx
from app.schemas.common import Page
from app.schemas.workspace import MemberOut, MemberUpdate
from app.services import members as svc
from app.services.pagination import DEFAULT_LIMIT, MAX_LIMIT

router = APIRouter(prefix="/workspaces/{workspace_id}/members", tags=["members"])

Limit = Annotated[int, Query(ge=1, le=MAX_LIMIT)]


@router.get("", operation_id="listMembers")
async def list_members(
    ctx: ViewerCtx, session: SessionDep, cursor: str | None = None, limit: Limit = DEFAULT_LIMIT
) -> Page[MemberOut]:
    items, next_cursor = await svc.list_members(session, ctx.workspace.id, cursor=cursor, limit=limit)
    return Page(items=[MemberOut.model_validate(i) for i in items], next_cursor=next_cursor)


@router.patch("/{user_id}", operation_id="updateMember")
async def update_member(user_id: str, body: MemberUpdate, ctx: AdminCtx, session: SessionDep) -> MemberOut:
    member = await svc.change_role(
        session,
        ctx.workspace,
        actor_id=ctx.user.id,
        actor_role=ctx.role,
        target_user_id=user_id,
        new_role=body.role,
    )
    await session.commit()
    return MemberOut.model_validate(member)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="removeMember")
async def remove_member(user_id: str, ctx: ViewerCtx, session: SessionDep) -> None:
    """Remove a member (admin+), or leave the workspace (any member, own user id)."""
    await svc.remove_member(
        session, ctx.workspace, actor_id=ctx.user.id, actor_role=ctx.role, target_user_id=user_id
    )
    await session.commit()
