"""Workspace analytics (admins)."""

from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Query

from app.core.deps import AdminCtx, SessionDep
from app.schemas.analytics import AnalyticsOut
from app.services.analytics import workspace_analytics

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["analytics"])


@router.get("/analytics", operation_id="getWorkspaceAnalytics")
async def get_analytics(
    ctx: AdminCtx, session: SessionDep, days: Annotated[int, Query(ge=1, le=365)] = 30
) -> AnalyticsOut:
    """Questions per day, the most-cited sources and unanswered questions over the last `days`."""
    data = await workspace_analytics(session, ctx.workspace.id, days=days)
    return AnalyticsOut(**asdict(data), days=days)
