from datetime import datetime
from typing import Literal

from app.schemas.common import ApiModel

PlanName = Literal["free", "pro", "team"]


class PlanLimitsOut(ApiModel):
    sources: int
    storage_mb: int
    monthly_ai_tokens: int
    members: int


class PlanUsageOut(ApiModel):
    sources: int
    storage_mb: float
    monthly_ai_tokens: int
    members: int


class PlanOut(ApiModel):
    plan: PlanName
    limits: PlanLimitsOut
    # Whether this server can sell this plan (Stripe is set up and the plan has a price).
    available: bool


class SubscriptionOut(ApiModel):
    status: str | None
    current_period_end: datetime | None
    cancel_at_period_end: bool


class BillingOut(ApiModel):
    plan: PlanName
    limits: PlanLimitsOut
    usage: PlanUsageOut
    # The month the AI token count started (UTC).
    usage_since: datetime
    subscription: SubscriptionOut | None
    # Whether billing (Stripe) is set up on this server.
    enabled: bool
    plans: list[PlanOut]


class CheckoutIn(ApiModel):
    plan: Literal["pro", "team"]


class RedirectOut(ApiModel):
    url: str
