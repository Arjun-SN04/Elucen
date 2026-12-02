from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Query

from app.core.deps import SessionDep, ViewerCtx
from app.schemas.search import SearchOut
from app.services import search as svc

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["search"])


@router.get("/search", operation_id="searchWorkspace")
async def search(
    ctx: ViewerCtx,
    session: SessionDep,
    q: Annotated[str, Query(max_length=200)] = "",
    limit: Annotated[int, Query(ge=1, le=20)] = 6,
) -> SearchOut:
    """Pages, sources, passages and the caller's conversations matching `q`, grouped."""
    results = await svc.search(session, ctx.workspace.id, ctx.user.id, q, limit=limit)
    return SearchOut.model_validate(asdict(results))
