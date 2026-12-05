import asyncio
import uuid

from app.core.config import get_settings
from app.core.tracing import trace_scope
from app.services.db_ai import run_fill
from app.worker.celery_app import celery_app
from app.worker.runtime import fill_deps


async def _run(property_id: uuid.UUID, row_ids: list[uuid.UUID] | None, force: bool) -> None:
    with trace_scope("ai_column"):
        async with fill_deps(get_settings()) as deps:
            await run_fill(deps, property_id, row_ids=row_ids, force=force)


@celery_app.task(name="fill_ai_column", soft_time_limit=30 * 60, time_limit=31 * 60)  # type: ignore[untyped-decorator]
def fill_ai_column(property_id: str, row_ids: list[str] | None = None, force: bool = False) -> None:
    """Fill an AI column's cells with the fast model. Failures are recorded per cell."""
    asyncio.run(
        _run(uuid.UUID(property_id), [uuid.UUID(r) for r in row_ids] if row_ids is not None else None, force)
    )
