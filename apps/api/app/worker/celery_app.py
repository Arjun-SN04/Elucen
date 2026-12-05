"""Celery app. Start a worker with: celery -A app.worker.celery_app worker --loglevel=INFO"""

import ssl
from typing import Any

from celery import Celery

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.core.observability import init_observability

settings = get_settings()
configure_logging(settings.log_level, json=settings.environment != "development")
init_observability(settings, "worker")


def broker_options(redis_url: str) -> dict[str, Any]:
    """Cloud Redis (Upstash, Redis Cloud, ...) uses TLS: `rediss://`. Celery needs the certificate
    policy spelled out; certificates are verified unless the URL sets `ssl_cert_reqs`."""
    options: dict[str, Any] = {
        # Managed Redis closes idle connections; keep them alive and check them regularly.
        "broker_transport_options": {"socket_keepalive": True, "health_check_interval": 30},
    }
    if redis_url.startswith("rediss://") and "ssl_cert_reqs" not in redis_url:
        options["broker_use_ssl"] = {"ssl_cert_reqs": ssl.CERT_REQUIRED}
    return options


celery_app = Celery(
    "elucen",
    broker=settings.redis_url,
    include=[
        "app.worker.tasks.ingest",
        "app.worker.tasks.email",
        "app.worker.tasks.ai_column",
        "app.worker.tasks.studio",
        "app.worker.tasks.evals",
    ],
)
celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    task_ignore_result=True,
    # A task is acknowledged after it finishes, so a crashed worker's job is retried.
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    task_soft_time_limit=20 * 60,
    task_time_limit=25 * 60,
    broker_connection_retry_on_startup=True,
    worker_hijack_root_logger=False,
    **broker_options(settings.redis_url),
)
