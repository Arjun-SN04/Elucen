"""Running async code from synchronous Celery tasks.

Each task run gets its own event loop (asyncio.run), so it also gets its own database
engine (a small pool, disposed when the task ends: connections can't be shared across loops)
and Redis client.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import redis.asyncio as aioredis

from app.core.config import Settings
from app.core.events import RedisEventBus
from app.db.session import create_engine, create_sessionmaker
from app.llm.services import build_ai_services, build_media_services
from app.services.db_ai import FillDeps
from app.services.ingestion import IngestionDeps
from app.storage.s3 import S3Storage


@asynccontextmanager
async def ingestion_deps(settings: Settings) -> AsyncIterator[IngestionDeps]:
    engine = create_engine(settings, task_scoped=True)
    redis = aioredis.from_url(settings.redis_url, health_check_interval=30, socket_keepalive=True)
    ai = build_ai_services(settings)
    media = build_media_services(settings)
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
            transcriber=media.transcriber,
            page_reader=media.page_reader,
            pdf_converter=media.pdf_converter,
        )
    finally:
        await redis.aclose()
        await engine.dispose()


@asynccontextmanager
async def fill_deps(settings: Settings) -> AsyncIterator[FillDeps]:
    engine = create_engine(settings, task_scoped=True)
    redis = aioredis.from_url(settings.redis_url, health_check_interval=30, socket_keepalive=True)
    try:
        yield FillDeps(
            sessionmaker=create_sessionmaker(engine),
            chat=build_ai_services(settings).fast,
            events=RedisEventBus(redis),
        )
    finally:
        await redis.aclose()
        await engine.dispose()
