"""Plans, limits from usage_events, Stripe Checkout/Portal and signed, idempotent webhooks."""

import hashlib
import hmac
import json
import time
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Plan, Role, UsageEvent, UsageKind, Workspace
from app.services import plans
from app.services.billing import StripeGateway
from tests.conftest import ALICE, BOB, FakeStorage, TokenFactory, add_member, create_workspace
from tests.helpers import make_pdf
from tests.test_sources_api import upload

WEBHOOK_SECRET = "whsec_test_secret"


class FakeGateway(StripeGateway):
    """The real gateway (prices and signature checks) with Stripe's network calls faked."""

    def __init__(self) -> None:
        super().__init__("sk_test_fake", WEBHOOK_SECRET, {Plan.pro: "price_pro", Plan.team: "price_team"})
        self.customers: list[dict[str, Any]] = []
        self.checkouts: list[dict[str, Any]] = []

    async def create_customer(self, *, workspace_id: uuid.UUID, name: str, email: str) -> str:
        self.customers.append({"workspace_id": workspace_id, "name": name, "email": email})
        return f"cus_{len(self.customers)}"

    async def checkout_url(self, **kwargs: Any) -> str:
        self.checkouts.append(kwargs)
        return "https://checkout.stripe.test/session"

    async def portal_url(self, *, customer_id: str, return_url: str) -> str:
        return f"https://billing.stripe.test/{customer_id}"


@pytest.fixture
def billing() -> FakeGateway:
    return FakeGateway()


def signed(event: dict[str, Any], secret: str = WEBHOOK_SECRET) -> tuple[bytes, dict[str, str]]:
    payload = json.dumps(event).encode()
    ts = int(time.time())
    sig = hmac.new(secret.encode(), f"{ts}.".encode() + payload, hashlib.sha256).hexdigest()
    return payload, {"stripe-signature": f"t={ts},v1={sig}", "content-type": "application/json"}


def subscription_event(
    wid: str, *, status: str, price: str = "price_pro", created: int | None = None, kind: str = "updated"
) -> dict[str, Any]:
    return {
        "id": f"evt_{uuid.uuid4().hex}",
        "type": f"customer.subscription.{kind}",
        "created": created or int(time.time()),
        "data": {
            "object": {
                "id": "sub_123",
                "customer": "cus_1",
                "status": status,
                "cancel_at_period_end": False,
                "metadata": {"workspace_id": wid},
                "items": {
                    "data": [{"price": {"id": price}, "current_period_end": int(time.time()) + 30 * 86400}]
                },
            }
        },
    }


async def send(client: httpx.AsyncClient, event: dict[str, Any]) -> httpx.Response:
    payload, headers = signed(event)
    return await client.post("/billing/webhook", content=payload, headers=headers)


async def test_billing_overview(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    db.add(
        UsageEvent(
            workspace_id=uuid.UUID(wid), user_id=ALICE.id, kind=UsageKind.chat, tokens_in=100, tokens_out=50
        )
    )
    db.add(UsageEvent(workspace_id=uuid.UUID(wid), user_id=ALICE.id, kind=UsageKind.embed, tokens_in=10_000))
    await db.commit()
    await add_member(db, wid, BOB, Role.viewer)
    data = (await client.get(f"/workspaces/{wid}/billing", headers=tokens.headers(BOB))).json()
    assert data["plan"] == "free" and data["enabled"] is True and data["subscription"] is None
    # Embeddings don't count against AI tokens.
    assert data["usage"] == {"sources": 0, "storage_mb": 0.0, "monthly_ai_tokens": 150, "members": 2}
    assert data["limits"]["sources"] == plans.LIMITS[Plan.free].sources
    assert [(p["plan"], p["available"]) for p in data["plans"]] == [
        ("free", True),
        ("pro", True),
        ("team", True),
    ]
    # Only the owner can buy.
    resp = await client.post(
        f"/workspaces/{wid}/billing/checkout", json={"plan": "pro"}, headers=tokens.headers(BOB)
    )
    assert resp.status_code == 403


@pytest.mark.parametrize("billing", [None])
async def test_billing_off_without_stripe(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    data = (await client.get(f"/workspaces/{wid}/billing", headers=tokens.headers(ALICE))).json()
    assert data["enabled"] is False and [p["available"] for p in data["plans"]] == [True, False, False]
    resp = await client.post(
        f"/workspaces/{wid}/billing/checkout", json={"plan": "pro"}, headers=tokens.headers(ALICE)
    )
    assert resp.status_code == 503 and resp.json()["error"]["code"] == "billing_disabled"


async def test_source_storage_and_seat_limits(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(
        plans.LIMITS, Plan.free, plans.Limits(sources=1, storage_mb=1, monthly_ai_tokens=10, members=2)
    )
    wid = await create_workspace(client, tokens, ALICE)
    headers = tokens.headers(ALICE)

    big = await client.post(
        f"/workspaces/{wid}/sources/upload-url",
        json={"filename": "big.pdf", "size_bytes": 2 * 1024 * 1024},
        headers=headers,
    )
    assert big.status_code == 402 and big.json()["error"]["details"]["limit"] == "storage_mb"
    await upload(client, tokens, storage, wid, make_pdf(pages=1))
    second = await client.post(
        f"/workspaces/{wid}/sources", json={"kind": "link", "url": "https://example.com"}, headers=headers
    )
    assert second.status_code == 402 and second.json()["error"]["code"] == "plan_limit"
    assert "50" not in second.json()["error"]["message"] and "Upgrade" in second.json()["error"]["message"]

    invite = await client.post(
        f"/workspaces/{wid}/invitations", json={"email": "bob@example.com", "role": "editor"}, headers=headers
    )
    assert invite.status_code == 201
    over = await client.post(
        f"/workspaces/{wid}/invitations",
        json={"email": "dave@example.com", "role": "editor"},
        headers=headers,
    )
    assert over.status_code == 402 and over.json()["error"]["details"]["limit"] == "members"


async def test_monthly_ai_tokens_limit_blocks_ai_features(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setitem(
        plans.LIMITS, Plan.free, plans.Limits(sources=10, storage_mb=10, monthly_ai_tokens=1000, members=5)
    )
    wid = await create_workspace(client, tokens, ALICE)
    headers = tokens.headers(ALICE)
    db.add(
        UsageEvent(
            workspace_id=uuid.UUID(wid), user_id=ALICE.id, kind=UsageKind.agent, tokens_in=900, tokens_out=100
        )
    )
    await db.commit()

    conv = (await client.post(f"/workspaces/{wid}/conversations", json={}, headers=headers)).json()
    chat = await client.post(
        f"/workspaces/{wid}/conversations/{conv['id']}/messages", json={"content": "Hi?"}, headers=headers
    )
    assert chat.status_code == 402 and chat.json()["error"]["details"]["limit"] == "monthly_ai_tokens"
    research = await client.post(
        f"/workspaces/{wid}/research", json={"goal": "Something useful"}, headers=headers
    )
    assert research.status_code == 402
    design = await client.post(
        f"/workspaces/{wid}/databases", json={"prompt": "A reading list"}, headers=headers
    )
    assert design.status_code == 402
    # Non-AI work still works.
    assert (
        await client.post(f"/workspaces/{wid}/databases", json={"template": "blank"}, headers=headers)
    ).status_code == 201


async def test_checkout_webhooks_and_portal_lift_and_restore_limits(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    billing: FakeGateway,
    db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(
        plans.LIMITS, Plan.free, plans.Limits(sources=1, storage_mb=10, monthly_ai_tokens=10, members=5)
    )
    wid = await create_workspace(client, tokens, ALICE)
    headers = tokens.headers(ALICE)
    await upload(client, tokens, storage, wid, make_pdf(pages=1))
    blocked = await client.post(
        f"/workspaces/{wid}/sources", json={"kind": "link", "url": "https://example.com"}, headers=headers
    )
    assert blocked.status_code == 402

    # Owner starts Checkout: a customer is made once and the session points back to settings.
    resp = await client.post(f"/workspaces/{wid}/billing/checkout", json={"plan": "pro"}, headers=headers)
    assert resp.json() == {"url": "https://checkout.stripe.test/session"}
    assert billing.customers == [{"workspace_id": uuid.UUID(wid), "name": "Team", "email": ALICE.email}]
    checkout = billing.checkouts[0]
    assert checkout["price_id"] == "price_pro" and checkout["customer_id"] == "cus_1"
    assert checkout["success_url"] == f"http://web.test/w/{wid}/settings/billing?checkout=success"

    # Stripe reports the completed checkout and the active subscription.
    done = {
        "id": "evt_checkout",
        "type": "checkout.session.completed",
        "created": int(time.time()),
        "data": {
            "object": {
                "mode": "subscription",
                "client_reference_id": wid,
                "customer": "cus_1",
                "subscription": "sub_123",
            }
        },
    }
    assert (await send(client, done)).json() == {"received": True, "duplicate": False}
    active = subscription_event(wid, status="active")
    assert (await send(client, active)).status_code == 200
    assert (await send(client, active)).json()["duplicate"] is True

    data = (await client.get(f"/workspaces/{wid}/billing", headers=headers)).json()
    assert data["plan"] == "pro" and data["subscription"]["status"] == "active"
    assert data["limits"]["sources"] == plans.LIMITS[Plan.pro].sources
    # The upgrade lifts the limit.
    ok = await client.post(
        f"/workspaces/{wid}/sources", json={"kind": "link", "url": "https://example.com"}, headers=headers
    )
    assert ok.status_code == 201
    # A second checkout is refused; the portal is offered instead.
    again = await client.post(f"/workspaces/{wid}/billing/checkout", json={"plan": "team"}, headers=headers)
    assert again.status_code == 409
    portal = await client.post(f"/workspaces/{wid}/billing/portal", headers=headers)
    assert portal.json() == {"url": "https://billing.stripe.test/cus_1"}

    # A late, older event doesn't undo the newer state.
    stale = subscription_event(wid, status="incomplete", created=int(time.time()) - 3600)
    await send(client, stale)
    workspace = await db.get(Workspace, uuid.UUID(wid))
    assert workspace is not None
    await db.refresh(workspace)
    assert workspace.plan == Plan.pro

    # Moving to Team, then cancelling, back to Free.
    await send(
        client, subscription_event(wid, status="active", price="price_team", created=int(time.time()) + 1)
    )
    await db.refresh(workspace)
    assert workspace.plan == Plan.team
    await send(
        client, subscription_event(wid, status="canceled", kind="deleted", created=int(time.time()) + 2)
    )
    await db.refresh(workspace)
    assert workspace.plan == Plan.free


async def test_webhook_rejects_bad_signatures(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    payload, headers = signed(subscription_event(wid, status="active"), secret="whsec_wrong")
    resp = await client.post("/billing/webhook", content=payload, headers=headers)
    assert resp.status_code == 400 and resp.json()["error"]["code"] == "invalid_webhook"
    resp = await client.post("/billing/webhook", content=payload)
    assert resp.status_code == 400
    data = (await client.get(f"/workspaces/{wid}/billing", headers=tokens.headers(ALICE))).json()
    assert data["plan"] == "free"
