"""Outgoing email over SMTP (Mailpit locally, any SMTP provider in production)."""

from dataclasses import dataclass
from email.message import EmailMessage
from typing import Protocol

import aiosmtplib
import structlog

from app.core.config import Settings

log = structlog.get_logger(__name__)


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

    async def send(self, email: OutgoingEmail) -> None:
        msg = EmailMessage()
        msg["From"] = self._s.smtp_from
        msg["To"] = email.to
        msg["Subject"] = email.subject
        msg.set_content(email.text)
        msg.add_alternative(email.html, subtype="html")
        try:
            await aiosmtplib.send(
                msg,
                hostname=self._s.smtp_host,
                port=self._s.smtp_port,
                username=self._s.smtp_user or None,
                password=self._s.smtp_password or None,
                start_tls=self._s.smtp_starttls,
                timeout=10,
            )
        except (aiosmtplib.SMTPException, OSError) as exc:
            # Delivery is best-effort; the invitation still exists and can be re-sent.
            log.error("email_send_failed", to_domain=email.to.rsplit("@", 1)[-1], error=str(exc))
