from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from app.core.deps import SessionDep
from app.core.errors import AppError

router = APIRouter(tags=["health"])


class HealthOut(BaseModel):
    status: str


@router.get("/health", operation_id="health")
async def health() -> HealthOut:
    """Liveness: the process is up."""
    return HealthOut(status="ok")


@router.get("/ready", operation_id="ready", responses={503: {"description": "Not ready"}})
async def ready(session: SessionDep) -> HealthOut:
    """Readiness: dependencies (database) are reachable."""
    try:
        await session.execute(text("SELECT 1"))
    except Exception as exc:
        raise AppError("Database unavailable.", code="not_ready", status_code=503) from exc
    return HealthOut(status="ok")
