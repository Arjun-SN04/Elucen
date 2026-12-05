from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import redis.asyncio as aioredis
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import Settings, get_settings
from app.core.email import QueuedEmailSender
from app.core.errors import install_error_handlers
from app.core.events import RedisEventBus
from app.core.jobs import CeleryJobQueue
from app.core.logging import RequestContextMiddleware, configure_logging
from app.core.observability import init_observability
from app.core.ratelimit import RedisRateLimiter
from app.core.security import JWKSVerifier, http_jwks_fetcher
from app.db.session import create_engine, create_sessionmaker
from app.llm.services import build_ai_services
from app.routers import (
    analytics,
    api_keys,
    billing,
    comments,
    conversations,
    databases,
    evals,
    health,
    internal,
    invitations,
    me,
    members,
    notifications,
    page_ai,
    pages,
    public,
    public_api,
    search,
    sources,
    studio,
    workspaces,
)
from app.schemas.common import ErrorResponse
from app.services.billing import build_gateway
from app.storage.s3 import S3Storage

API_PREFIX = "/v1"


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, json=settings.environment != "development")
    init_observability(settings, "api")

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        engine = create_engine(settings)
        app.state.engine = engine
        app.state.sessionmaker = create_sessionmaker(engine)
        app.state.jwks_verifier = JWKSVerifier(
            http_jwks_fetcher(settings.auth_jwks_url),
            issuer=settings.auth_jwt_issuer,
            audience=settings.auth_jwt_audience,
            cache_seconds=settings.auth_jwks_cache_seconds,
            min_refetch_seconds=settings.auth_jwks_min_refetch_seconds,
            leeway_seconds=settings.auth_clock_leeway_seconds,
        )
        app.state.email_sender = QueuedEmailSender()
        redis = aioredis.from_url(settings.redis_url, health_check_interval=30, socket_keepalive=True)
        app.state.redis = redis
        app.state.event_bus = RedisEventBus(redis)
        app.state.rate_limiter = RedisRateLimiter(redis)
        app.state.storage = S3Storage(settings)
        app.state.job_queue = CeleryJobQueue()
        app.state.ai = build_ai_services(settings)
        app.state.billing = build_gateway(settings)
        yield
        await redis.aclose()
        await engine.dispose()

    app = FastAPI(
        title="Elucen API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None,
        responses={
            401: {"model": ErrorResponse, "description": "Not authenticated"},
            403: {"model": ErrorResponse, "description": "Forbidden"},
            404: {"model": ErrorResponse, "description": "Not found"},
            422: {"model": ErrorResponse, "description": "Validation error"},
            429: {"model": ErrorResponse, "description": "Rate limited"},
        },
    )
    app.state.settings = settings
    install_error_handlers(app)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_origin],
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Request-ID"],
        max_age=600,
    )
    app.add_middleware(RequestContextMiddleware)

    for router in (
        health.router,
        me.router,
        workspaces.router,
        members.router,
        invitations.router,
        sources.router,
        conversations.router,
        pages.router,
        databases.router,
        studio.router,
        evals.router,
        analytics.router,
        billing.router,
        api_keys.router,
        public_api.router,
        page_ai.router,
        search.router,
        public.router,
        comments.router,
        notifications.router,
        internal.router,
    ):
        app.include_router(router, prefix=API_PREFIX)
    return app


app = create_app()
