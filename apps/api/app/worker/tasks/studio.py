"""Research runs, audio overviews and study sets run here, off the request path."""

import asyncio
import uuid

from app.core.config import get_settings
from app.core.tracing import trace_scope
from app.services.research import execute
from app.services.studio import generate_study_set, produce_audio
from app.worker.celery_app import celery_app
from app.worker.runtime import research_deps, studio_deps


async def _research(run_id: uuid.UUID) -> None:
    with trace_scope("research"):
        async with research_deps(get_settings()) as deps:
            await execute(deps, run_id)


async def _audio(overview_id: uuid.UUID) -> None:
    with trace_scope("audio_overview"):
        async with studio_deps(get_settings()) as deps:
            await produce_audio(deps, overview_id)


async def _study(set_id: uuid.UUID, count: int) -> None:
    with trace_scope("study_set"):
        async with studio_deps(get_settings()) as deps:
            await generate_study_set(deps, set_id, count)


# The agent enforces its own timeout (RESEARCH_TIMEOUT_SECONDS, at most 30 minutes); these limits
# are a backstop. No retries: a half-done run is marked failed rather than repeated.
@celery_app.task(name="run_research", soft_time_limit=35 * 60, time_limit=36 * 60)  # type: ignore[untyped-decorator]
def run_research(run_id: str) -> None:
    asyncio.run(_research(uuid.UUID(run_id)))


@celery_app.task(name="make_audio_overview", soft_time_limit=15 * 60, time_limit=16 * 60)  # type: ignore[untyped-decorator]
def make_audio_overview(overview_id: str) -> None:
    asyncio.run(_audio(uuid.UUID(overview_id)))


@celery_app.task(name="make_study_set", soft_time_limit=5 * 60, time_limit=6 * 60)  # type: ignore[untyped-decorator]
def make_study_set(set_id: str, count: int = 10) -> None:
    asyncio.run(_study(uuid.UUID(set_id), count))
