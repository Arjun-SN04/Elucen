"""Celery app. Start a worker with: celery -A app.worker.celery_app worker --loglevel=INFO"""

from celery import Celery

from app.core.config import get_settings
from app.core.logging import configure_logging

settings = get_settings()
configure_logging(settings.log_level, json=settings.environment != "development")

celery_app = Celery("elucen", broker=settings.redis_url, include=["app.worker.tasks.ingest"])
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
)
