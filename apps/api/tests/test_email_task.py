from unittest.mock import AsyncMock, patch

import aiosmtplib
import pytest
from celery.exceptions import Retry

from app.core.email import OutgoingEmail, QueuedEmailSender
from app.worker.tasks.email import send_email

MAIL = OutgoingEmail(to="bob@example.com", subject="Hi", text="Hello", html="<p>Hello</p>")


async def test_queued_sender_hands_the_email_to_the_worker() -> None:
    with patch.object(send_email, "delay") as delay:
        await QueuedEmailSender().send(MAIL)
    delay.assert_called_once_with(
        {"to": "bob@example.com", "subject": "Hi", "text": "Hello", "html": "<p>Hello</p>"}
    )


def test_task_delivers_over_smtp() -> None:
    with patch("app.core.email.aiosmtplib.send", new=AsyncMock()) as smtp:
        send_email.apply(
            args=({"to": MAIL.to, "subject": MAIL.subject, "text": MAIL.text, "html": MAIL.html},)
        ).get()
    sent = smtp.await_args.args[0]
    assert sent["To"] == "bob@example.com"
    assert sent["Subject"] == "Hi"


def test_task_schedules_a_retry_on_smtp_failure() -> None:
    failing = AsyncMock(side_effect=aiosmtplib.SMTPServerDisconnected("gone"))
    payload = {"to": MAIL.to, "subject": MAIL.subject, "text": MAIL.text, "html": MAIL.html}
    with patch("app.core.email.aiosmtplib.send", new=failing), pytest.raises(Retry):
        send_email.apply(args=(payload,), throw=True).get()
    assert failing.await_count == 1
