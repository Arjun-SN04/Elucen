"""Plan, usage and billing for a workspace, and the Stripe webhook."""

from dataclasses import asdict

from fastapi import APIRouter, Request

from app.core.deps import BillingDep, OwnerCtx, SessionDep, SettingsDep, ViewerCtx
from app.core.errors import AppError
from app.db.models import Plan
from app.schemas.billing import (
    BillingOut,
    CheckoutIn,
    PlanLimitsOut,
    PlanOut,
    PlanUsageOut,
    RedirectOut,
    SubscriptionOut,
)
from app.services import billing as svc
from app.services import plans

router = APIRouter(tags=["billing"])


def _require(gateway: svc.BillingGateway | None) -> svc.BillingGateway:
    if gateway is None:
        raise AppError("Billing isn't set up on this server.", code="billing_disabled", status_code=503)
    return gateway


@router.get("/workspaces/{workspace_id}/billing", response_model=BillingOut)
async def get_billing(ctx: ViewerCtx, session: SessionDep, gateway: BillingDep) -> BillingOut:
    """The plan, its limits, this month's usage and the subscription. Any member can see it."""
    workspace = ctx.workspace
    sub = await svc.get_subscription(session, workspace.id)
    used = await plans.usage(session, workspace)
    return BillingOut(
        plan=workspace.plan.value,
        limits=PlanLimitsOut(**asdict(plans.limits_for(workspace))),
        usage=PlanUsageOut(**used.as_dict()),
        usage_since=plans.month_start(),
        subscription=SubscriptionOut(
            status=sub.status,
            current_period_end=sub.current_period_end,
            cancel_at_period_end=sub.cancel_at_period_end,
        )
        if sub and sub.stripe_subscription_id
        else None,
        enabled=gateway is not None,
        plans=[
            PlanOut(
                plan=plan.value,
                limits=PlanLimitsOut(**asdict(limits)),
                available=plan == Plan.free or (gateway is not None and gateway.price_for(plan) is not None),
            )
            for plan, limits in plans.LIMITS.items()
        ],
    )


@router.post("/workspaces/{workspace_id}/billing/checkout", response_model=RedirectOut)
async def start_checkout(
    body: CheckoutIn, ctx: OwnerCtx, session: SessionDep, gateway: BillingDep, settings: SettingsDep
) -> RedirectOut:
    """A Stripe Checkout link to subscribe to a plan. Owner only."""
    url = await svc.checkout(
        session, _require(gateway), ctx.workspace, Plan(body.plan), ctx.user.email, settings.web_origin
    )
    return RedirectOut(url=url)


@router.post("/workspaces/{workspace_id}/billing/portal", response_model=RedirectOut)
async def open_portal(
    ctx: OwnerCtx, session: SessionDep, gateway: BillingDep, settings: SettingsDep
) -> RedirectOut:
    """A Stripe Customer Portal link to change the plan, card or invoices, or cancel. Owner only."""
    return RedirectOut(url=await svc.portal(session, _require(gateway), ctx.workspace, settings.web_origin))


@router.post("/billing/webhook", include_in_schema=False)
async def stripe_webhook(request: Request, session: SessionDep, gateway: BillingDep) -> dict[str, bool]:
    """Stripe events. Verified with the signing secret; each event is applied once."""
    gw = _require(gateway)
    event = gw.parse_event(await request.body(), request.headers.get("stripe-signature", ""))
    applied = await svc.handle_event(session, gw, event)
    return {"received": True, "duplicate": not applied}
