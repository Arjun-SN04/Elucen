"""Running async code from synchronous Celery tasks.

Each task run gets its own event loop (asyncio.run), so it also gets its own database
engine (NullPool: connections can't be shared across loops) and Redis client.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import redis.asyncio as aioredis
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import Settings
from app.core.events import RedisEventBus
from app.db.session import create_sessionmaker
from app.llm.services import build_ai_services
from app.services.ingestion import IngestionDeps
from app.storage.s3 import S3Storage


@asynccontextmanager
async def ingestion_deps(settings: Settings) -> AsyncIterator[IngestionDeps]:
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    redis = aioredis.from_url(settings.redis_url)
    ai = build_ai_services(settings)
    try:
        yield IngestionDeps(
            sessionmaker=create_sessionmaker(engine),
            storage=S3Storage(settings),
            embedder=ai.embedder,
            fast_chat=ai.fast,
            events=RedisEventBus(redis),
            max_upload_bytes=settings.max_upload_bytes,
            embedding_batch_size=settings.embedding_batch_size,
            youtube_proxy_url=settings.youtube_proxy_url or None,
        )
    finally:
        await redis.aclose()
        await engine.dispose()
