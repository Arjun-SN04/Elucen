import asyncio
import uuid

from app.core.config import get_settings
from app.core.tracing import trace_scope
from app.services.ingestion import ingest
from app.worker.celery_app import celery_app
from app.worker.runtime import ingestion_deps


async def _run(source_id: uuid.UUID) -> None:
    with trace_scope("ingest"):
        async with ingestion_deps(get_settings()) as deps:
            await ingest(deps, source_id)


@celery_app.task(name="ingest_source")  # type: ignore[untyped-decorator]
def ingest_source(source_id: str) -> None:
    """Parse, chunk and embed a source. Errors are recorded on the source, not raised."""
    asyncio.run(_run(uuid.UUID(source_id)))
