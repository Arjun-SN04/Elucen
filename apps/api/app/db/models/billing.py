"""Billing (Stripe) and public API keys (Phase 6)."""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey


class Subscription(Timestamps, Base):
    """A workspace's Stripe customer and subscription. The workspace's `plan` follows it."""

    __tablename__ = "subscriptions"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True
    )
    stripe_customer_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    stripe_subscription_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    # free | pro | team
    plan: Mapped[str] = mapped_column(String(20), default="free", server_default="free")
    # Stripe's status: active, trialing, past_due, canceled, unpaid, incomplete, …
    status: Mapped[str | None] = mapped_column(String(30))
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_at_period_end: Mapped[bool] = mapped_column(default=False, server_default="false")
    # `created` of the last subscription event applied, so late, out-of-order events are ignored.
    last_event_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class StripeEvent(Base):
    """Webhook events already handled. Stripe retries deliveries; each event is applied once."""

    __tablename__ = "stripe_events"

    id: Mapped[str] = mapped_column(String(255), primary_key=True)
    type: Mapped[str] = mapped_column(String(100))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ApiKey(UUIDPrimaryKey, Timestamps, Base):
    """A workspace API key. Only a SHA-256 hash of the secret is stored; the full key is shown once.

    Requests made with the key act as `created_by`, with that member's current role."""

    __tablename__ = "api_keys"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    created_by: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(String(100))
    # The visible start of the key ("elk_ab12cd34"), to tell keys apart.
    prefix: Mapped[str] = mapped_column(String(20), unique=True)
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
