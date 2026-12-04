import asyncio
from typing import Any

import structlog
from celery import Task

from app.core.config import get_settings
from app.core.email import SEND_ERRORS, OutgoingEmail, SmtpEmailSender
from app.worker.celery_app import celery_app

log = structlog.get_logger(__name__)


@celery_app.task(  # type: ignore[untyped-decorator]
    name="send_email",
    bind=True,
    autoretry_for=SEND_ERRORS,
    max_retries=6,
    retry_backoff=30,  # 30 s, 1 min, 2 min, ... capped below
    retry_backoff_max=30 * 60,
    retry_jitter=True,
    soft_time_limit=60,
    time_limit=90,
)
def send_email(self: Task, email: dict[str, Any]) -> None:
    """Send one email over SMTP. SMTP and network errors are retried with exponential backoff."""
    message = OutgoingEmail(**email)
    try:
        asyncio.run(SmtpEmailSender(get_settings()).deliver(message))
    except SEND_ERRORS as exc:
        domain = message.to.rsplit("@", 1)[-1]
        if self.request.retries >= self.max_retries:
            log.error("email_send_gave_up", to_domain=domain, error=str(exc))
        else:
            log.warning(
                "email_send_retrying", to_domain=domain, attempt=self.request.retries + 1, error=str(exc)
            )
        raise
