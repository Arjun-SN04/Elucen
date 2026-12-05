"""Stripe billing: Checkout to subscribe, the Customer Portal to manage, and webhooks that keep
each workspace's plan in step with its subscription.

Webhooks are verified with the endpoint's signing secret and applied once each (`stripe_events`).
Subscription events carry the whole subscription, so the latest state wins; an event older than
the last one applied is ignored, which makes out-of-order deliveries harmless.
"""

import asyncio
import json
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

import stripe
import structlog
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.db.base import utcnow
from app.db.models import Plan, StripeEvent, Subscription, Workspace

log = structlog.get_logger(__name__)

# Statuses in which the paid plan applies. past_due keeps it while Stripe retries the payment.
PAID_STATUSES = frozenset({"active", "trialing", "past_due"})


class InvalidWebhook(AppError):
    status_code = 400
    code = "invalid_webhook"


class BillingGateway(Protocol):
    def price_for(self, plan: Plan) -> str | None: ...

    def plan_for(self, price_id: str) -> Plan | None: ...

    async def create_customer(self, *, workspace_id: uuid.UUID, name: str, email: str) -> str: ...

    async def checkout_url(
        self, *, customer_id: str, price_id: str, workspace_id: uuid.UUID, success_url: str, cancel_url: str
    ) -> str: ...

    async def portal_url(self, *, customer_id: str, return_url: str) -> str: ...

    def parse_event(self, payload: bytes, signature: str) -> dict[str, Any]: ...


@dataclass
class StripeGateway:
    """Stripe's API, called in a thread (the SDK is synchronous)."""

    secret_key: str
    webhook_secret: str
    prices: dict[Plan, str]

    def __post_init__(self) -> None:
        self._client = stripe.StripeClient(self.secret_key)

    def price_for(self, plan: Plan) -> str | None:
        return self.prices.get(plan)

    def plan_for(self, price_id: str) -> Plan | None:
        return next((plan for plan, price in self.prices.items() if price == price_id), None)

    async def create_customer(self, *, workspace_id: uuid.UUID, name: str, email: str) -> str:
        customer = await asyncio.to_thread(
            self._client.v1.customers.create,
            params={"name": name, "email": email, "metadata": {"workspace_id": str(workspace_id)}},
        )
        return str(customer.id)

    async def checkout_url(
        self, *, customer_id: str, price_id: str, workspace_id: uuid.UUID, success_url: str, cancel_url: str
    ) -> str:
        session = await asyncio.to_thread(
            self._client.v1.checkout.sessions.create,
            params={
                "mode": "subscription",
                "customer": customer_id,
                "client_reference_id": str(workspace_id),
                "line_items": [{"price": price_id, "quantity": 1}],
                "subscription_data": {"metadata": {"workspace_id": str(workspace_id)}},
                "allow_promotion_codes": True,
                "success_url": success_url,
                "cancel_url": cancel_url,
            },
        )
        return str(session.url)

    async def portal_url(self, *, customer_id: str, return_url: str) -> str:
        session = await asyncio.to_thread(
            self._client.v1.billing_portal.sessions.create,
            params={"customer": customer_id, "return_url": return_url},
        )
        return str(session.url)

    def parse_event(self, payload: bytes, signature: str) -> dict[str, Any]:
        try:
            stripe.WebhookSignature.verify_header(
                payload.decode(), signature, self.webhook_secret, tolerance=300
            )
            event: dict[str, Any] = json.loads(payload)
        except (stripe.SignatureVerificationError, ValueError) as exc:
            raise InvalidWebhook("The webhook signature or payload is invalid.") from exc
        return event


def build_gateway(settings: Settings) -> BillingGateway | None:
    """Stripe when its keys and at least one price are set; otherwise billing is off."""
    prices = {
        plan: price
        for plan, price in ((Plan.pro, settings.stripe_price_pro), (Plan.team, settings.stripe_price_team))
        if price
    }
    if not (settings.stripe_secret_key and settings.stripe_webhook_secret and prices):
        return None
    return StripeGateway(settings.stripe_secret_key, settings.stripe_webhook_secret, prices)


# ---------------------------------------------------------------------------- checkout and portal


async def get_subscription(session: AsyncSession, workspace_id: uuid.UUID) -> Subscription | None:
    return await session.get(Subscription, workspace_id)


async def checkout(
    session: AsyncSession,
    gateway: BillingGateway,
    workspace: Workspace,
    plan: Plan,
    email: str,
    web_origin: str,
) -> str:
    price = gateway.price_for(plan)
    if plan == Plan.free or price is None:
        raise AppError("That plan can't be bought here.", code="invalid_plan")
    sub = await get_subscription(session, workspace.id)
    if sub and sub.stripe_subscription_id and sub.status in PAID_STATUSES:
        raise AppError(
            "This workspace already has a subscription. Change it in the billing portal.",
            code="already_subscribed",
            status_code=409,
        )
    if sub is None:
        sub = Subscription(workspace_id=workspace.id)
        session.add(sub)
    if not sub.stripe_customer_id:
        sub.stripe_customer_id = await gateway.create_customer(
            workspace_id=workspace.id, name=workspace.name, email=email
        )
    await session.commit()
    base = f"{web_origin}/w/{workspace.id}/settings/billing"
    return await gateway.checkout_url(
        customer_id=sub.stripe_customer_id,
        price_id=price,
        workspace_id=workspace.id,
        success_url=f"{base}?checkout=success",
        cancel_url=f"{base}?checkout=cancelled",
    )


async def portal(
    session: AsyncSession, gateway: BillingGateway, workspace: Workspace, web_origin: str
) -> str:
    sub = await get_subscription(session, workspace.id)
    if sub is None or not sub.stripe_customer_id:
        raise AppError("This workspace has no billing account yet.", code="no_customer", status_code=409)
    return await gateway.portal_url(
        customer_id=sub.stripe_customer_id, return_url=f"{web_origin}/w/{workspace.id}/settings/billing"
    )


# ---------------------------------------------------------------------------- webhooks


def _ts(value: Any) -> datetime | None:
    return datetime.fromtimestamp(int(value), tz=UTC) if isinstance(value, (int, float)) and value else None


async def _workspace_for(session: AsyncSession, obj: dict[str, Any], *ids: Any) -> Workspace | None:
    for candidate in (*ids, (obj.get("metadata") or {}).get("workspace_id")):
        try:
            workspace = await session.get(Workspace, uuid.UUID(str(candidate))) if candidate else None
        except ValueError:
            workspace = None
        if workspace is not None:
            return workspace
    customer = obj.get("customer")
    if customer:
        sub = await session.scalar(
            select(Subscription).where(Subscription.stripe_customer_id == str(customer))
        )
        if sub is not None:
            return await session.get(Workspace, sub.workspace_id)
    return None


async def _apply_subscription(
    session: AsyncSession, gateway: BillingGateway, obj: dict[str, Any], event_time: datetime | None
) -> None:
    workspace = await _workspace_for(session, obj)
    if workspace is None:
        log.warning("stripe_subscription_unmatched", subscription=obj.get("id"))
        return
    sub = await get_subscription(session, workspace.id) or Subscription(workspace_id=workspace.id)
    session.add(sub)
    if event_time and sub.last_event_at and event_time < sub.last_event_at:
        return  # an older event arrived late
    items = (obj.get("items") or {}).get("data") or []
    first = items[0] if items else {}
    price_id = ((first.get("price") or {}).get("id")) or ""
    paid_plan = gateway.plan_for(price_id)
    status = str(obj.get("status") or "")
    sub.stripe_customer_id = sub.stripe_customer_id or (str(obj["customer"]) if obj.get("customer") else None)
    sub.stripe_subscription_id = str(obj.get("id")) if obj.get("id") else sub.stripe_subscription_id
    sub.status = status
    sub.cancel_at_period_end = bool(obj.get("cancel_at_period_end"))
    sub.current_period_end = _ts(first.get("current_period_end") or obj.get("current_period_end"))
    sub.last_event_at = event_time
    plan = paid_plan if paid_plan is not None and status in PAID_STATUSES else Plan.free
    sub.plan = plan.value
    if workspace.plan != plan:
        log.info("workspace_plan_changed", workspace_id=str(workspace.id), plan=plan.value, status=status)
    workspace.plan = plan


async def handle_event(session: AsyncSession, gateway: BillingGateway, event: dict[str, Any]) -> bool:
    """Apply a verified webhook event. Returns False if it was already handled."""
    event_id, kind = str(event.get("id") or ""), str(event.get("type") or "")
    if not event_id:
        raise InvalidWebhook("The event has no id.")
    session.add(StripeEvent(id=event_id, type=kind[:100], received_at=utcnow()))
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        return False
    obj: dict[str, Any] = (event.get("data") or {}).get("object") or {}
    event_time = _ts(event.get("created"))
    if kind == "checkout.session.completed" and obj.get("mode") == "subscription":
        workspace = await _workspace_for(session, obj, obj.get("client_reference_id"))
        if workspace is not None:
            sub = await get_subscription(session, workspace.id) or Subscription(workspace_id=workspace.id)
            session.add(sub)
            sub.stripe_customer_id = sub.stripe_customer_id or obj.get("customer")
            sub.stripe_subscription_id = obj.get("subscription") or sub.stripe_subscription_id
    elif kind in (
        "customer.subscription.created",
        "customer.subscription.updated",
        "customer.subscription.deleted",
    ):
        await _apply_subscription(session, gateway, obj, event_time)
    await session.commit()
    return True
