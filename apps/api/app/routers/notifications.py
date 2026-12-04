from typing import Annotated

from fastapi import APIRouter, Query, status

from app.core.deps import SessionDep, ViewerCtx
from app.schemas.comment import MarkRead, NotificationOut, UnreadCount
from app.services import notifications as svc

router = APIRouter(prefix="/workspaces/{workspace_id}/notifications", tags=["notifications"])


@router.get("", operation_id="listNotifications")
async def list_notifications(
    ctx: ViewerCtx,
    session: SessionDep,
    unread_only: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
) -> list[NotificationOut]:
    """The caller's notifications in this workspace, newest first."""
    views = await svc.list_notifications(
        session, ctx.workspace.id, ctx.user.id, unread_only=unread_only, limit=limit
    )
    return [NotificationOut.build(v) for v in views]


@router.get("/unread-count", operation_id="countUnreadNotifications")
async def unread_count(ctx: ViewerCtx, session: SessionDep) -> UnreadCount:
    return UnreadCount(unread=await svc.unread_count(session, ctx.workspace.id, ctx.user.id))


@router.post("/read", status_code=status.HTTP_204_NO_CONTENT, operation_id="markNotificationsRead")
async def mark_read(body: MarkRead, ctx: ViewerCtx, session: SessionDep) -> None:
    await svc.mark_read(session, ctx.workspace.id, ctx.user.id, body.ids)
    await session.commit()
