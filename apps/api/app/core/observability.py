"""Error reporting (Sentry) and LLM tracing (Langfuse), each off unless configured."""

import structlog

from app.core import tracing
from app.core.config import Settings

log = structlog.get_logger(__name__)


def _before_send(event: dict, hint: dict) -> dict | None:  # type: ignore[type-arg]
    # Expected application errors (4xx AppErrors) aren't bugs.
    exc = (hint or {}).get("exc_info", (None, None, None))[1]
    from app.core.errors import AppError

    if isinstance(exc, AppError) and exc.status_code < 500:
        return None
    return event


def init_observability(settings: Settings, component: str) -> None:
    """Call once per process: `component` is "api" or "worker"."""
    tracing.configure(settings.langfuse_public_key, settings.langfuse_secret_key, settings.langfuse_host)
    if not settings.sentry_dsn:
        return
    import sentry_sdk

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.environment,
        traces_sample_rate=settings.sentry_traces_sample_rate,
        before_send=_before_send,  # type: ignore[arg-type]
    )
    sentry_sdk.set_tag("component", component)
    log.info("sentry_on", component=component)
