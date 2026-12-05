"""Answer-quality evaluation runs."""

import asyncio
import uuid

from app.core.config import get_settings
from app.core.tracing import trace_scope
from app.services.evals import execute_run
from app.worker.celery_app import celery_app
from app.worker.runtime import eval_deps


async def _run(run_id: uuid.UUID) -> None:
    with trace_scope("eval"):
        async with eval_deps(get_settings()) as deps:
            await execute_run(deps, run_id)


# A run answers and judges up to 100 questions one at a time; no retries (a partial run is kept).
@celery_app.task(name="run_eval", soft_time_limit=60 * 60, time_limit=61 * 60)  # type: ignore[untyped-decorator]
def run_eval(run_id: str) -> None:
    asyncio.run(_run(uuid.UUID(run_id)))
