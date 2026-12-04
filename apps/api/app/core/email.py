"""Outgoing email over SMTP (Mailpit locally, any SMTP provider in production)."""

from dataclasses import asdict, dataclass
from email.message import EmailMessage
from typing import Protocol

import aiosmtplib
import structlog

from app.core.config import Settings

log = structlog.get_logger(__name__)

# Errors worth retrying: the SMTP server refused or failed, or the network did.
SEND_ERRORS: tuple[type[Exception], ...] = (aiosmtplib.SMTPException, OSError)


@dataclass(frozen=True)
class OutgoingEmail:
    to: str
    subject: str
    text: str
    html: str


class EmailSender(Protocol):
    async def send(self, email: OutgoingEmail) -> None: ...


class SmtpEmailSender:
    def __init__(self, settings: Settings) -> None:
        self._s = settings

    async def deliver(self, email: OutgoingEmail) -> None:
        """Send now; raises on SMTP or network errors (the worker task retries those)."""
        msg = EmailMessage()
        msg["From"] = self._s.smtp_from
        msg["To"] = email.to
        msg["Subject"] = email.subject
        msg.set_content(email.text)
        msg.add_alternative(email.html, subtype="html")
        await aiosmtplib.send(
            msg,
            hostname=self._s.smtp_host,
            port=self._s.smtp_port,
            username=self._s.smtp_user or None,
            password=self._s.smtp_password or None,
            # Port 465 is TLS from the first byte ("SMTPS"); 587 upgrades with STARTTLS.
            use_tls=self._s.smtp_port == 465,
            start_tls=self._s.smtp_starttls and self._s.smtp_port != 465,
            timeout=10,
        )

    async def send(self, email: OutgoingEmail) -> None:
        try:
            await self.deliver(email)
        except SEND_ERRORS as exc:
            # Best-effort; the invitation still exists and can be re-sent.
            log.error("email_send_failed", to_domain=email.to.rsplit("@", 1)[-1], error=str(exc))


class QueuedEmailSender:
    """Hands emails to the Celery worker, which retries failed sends with backoff."""

    async def send(self, email: OutgoingEmail) -> None:
        from app.worker.tasks.email import send_email

        send_email.delay(asdict(email))
