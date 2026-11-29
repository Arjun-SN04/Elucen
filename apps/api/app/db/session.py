from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import Settings
from app.db.url import asyncpg_target


def create_engine(settings: Settings, *, null_pool: bool = False) -> AsyncEngine:
    """The app's engine. `null_pool` for short-lived event loops (Celery tasks, migrations)."""
    target = asyncpg_target(settings.database_url, pooled=settings.database_pooled)
    if null_pool:
        return create_async_engine(target.url, connect_args=target.connect_args, poolclass=NullPool)
    return create_async_engine(
        target.url,
        connect_args=target.connect_args,
        pool_size=settings.db_pool_size,
        pool_pre_ping=True,
        # Cloud databases and poolers drop idle connections; recycle before they do.
        pool_recycle=300,
    )


def create_sessionmaker(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False, autoflush=False)


async def session_scope(maker: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    async with maker() as session:
        yield session
