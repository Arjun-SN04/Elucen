import re
import uuid
from datetime import timedelta

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.db.base import utcnow
from app.db.models import Invitation, Role
from tests.conftest import (
    ALICE,
    BOB,
    CAROL,
    FakeEmailSender,
    FakeUser,
    TokenFactory,
    add_member,
    create_workspace,
)


async def _invite(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    emails: FakeEmailSender,
    wid: str,
    email: str,
    role: str = "editor",
    actor: FakeUser = ALICE,
) -> str:
    resp = await client.post(
        f"/workspaces/{wid}/invitations", json={"email": email, "role": role}, headers=tokens.headers(actor)
    )
    assert resp.status_code == 201, resp.text
    match = re.search(r"http://web\.test/invite/([A-Za-z0-9_\-]+)", emails.sent[-1].text)
    assert match, emails.sent[-1].text
    return match.group(1)


async def test_full_invitation_flow(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender
) -> None:
    wid = await create_workspace(client, tokens, ALICE, "Acme")
    token = await _invite(client, tokens, emails, wid, "Bob@Example.com", "editor")

    mail = emails.sent[-1]
    assert mail.to == "bob@example.com"
    assert "Acme" in mail.subject and "Alice" in mail.subject

    preview = await client.get(f"/invitations/{token}", headers=tokens.headers(BOB))
    assert preview.status_code == 200
    assert preview.json() | {"expires_at": None} == {
        "workspace_id": wid,
        "workspace_name": "Acme",
        "workspace_icon": None,
        "email": "bob@example.com",
        "role": "editor",
        "expires_at": None,
        "status": "pending",
        "email_matches": True,
    }

    accepted = await client.post(f"/invitations/{token}/accept", headers=tokens.headers(BOB))
    assert accepted.status_code == 200
    assert accepted.json()["id"] == wid
    assert accepted.json()["role"] == "editor"

    listed = await client.get("/workspaces", headers=tokens.headers(BOB))
    assert wid in [w["id"] for w in listed.json()["items"]]
    members = await client.get(f"/workspaces/{wid}/members", headers=tokens.headers(BOB))
    assert {m["user_id"] for m in members.json()["items"]} == {ALICE.id, BOB.id}

    # Accepting again is idempotent for the same user; pending list is now empty.
    again = await client.post(f"/invitations/{token}/accept", headers=tokens.headers(BOB))
    assert again.status_code == 200
    pending = await client.get(f"/workspaces/{wid}/invitations", headers=tokens.headers(ALICE))
    assert pending.json() == []


async def test_token_is_stored_hashed(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    token = await _invite(client, tokens, emails, wid, BOB.email)
    stored = (await db.scalars(select(Invitation.token_hash))).all()
    assert token not in stored
    assert all(len(h) == 64 for h in stored)


async def test_wrong_email_cannot_accept(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    token = await _invite(client, tokens, emails, wid, BOB.email)
    preview = await client.get(f"/invitations/{token}", headers=tokens.headers(CAROL))
    assert preview.json()["email_matches"] is False
    resp = await client.post(f"/invitations/{token}/accept", headers=tokens.headers(CAROL))
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "invitation_email_mismatch"
    assert (await client.get(f"/workspaces/{wid}", headers=tokens.headers(CAROL))).status_code == 404


async def test_unverified_email_cannot_accept(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    token = await _invite(client, tokens, emails, wid, BOB.email)
    unverified_bob = FakeUser(id=BOB.id, email=BOB.email, name=BOB.name, verified=False)
    resp = await client.post(f"/invitations/{token}/accept", headers=tokens.headers(unverified_bob))
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "email_not_verified"


@pytest.mark.parametrize("settings_overrides", [{"require_email_verification": False}])
async def test_unverified_email_can_accept_when_verification_disabled(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    token = await _invite(client, tokens, emails, wid, BOB.email)
    unverified_bob = FakeUser(id=BOB.id, email=BOB.email, name=BOB.name, verified=False)
    resp = await client.post(f"/invitations/{token}/accept", headers=tokens.headers(unverified_bob))
    assert resp.status_code == 200
    assert resp.json()["id"] == wid


def test_verification_cannot_be_disabled_in_production() -> None:
    with pytest.raises(ValidationError, match="REQUIRE_EMAIL_VERIFICATION"):
        Settings(environment="production", require_email_verification=False)


async def test_expired_invitation(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    token = await _invite(client, tokens, emails, wid, BOB.email)
    await db.execute(update(Invitation).values(expires_at=utcnow() - timedelta(minutes=1)))
    await db.commit()
    preview = await client.get(f"/invitations/{token}", headers=tokens.headers(BOB))
    assert preview.json()["status"] == "expired"
    resp = await client.post(f"/invitations/{token}/accept", headers=tokens.headers(BOB))
    assert resp.status_code == 410
    assert resp.json()["error"]["code"] == "invitation_expired"


async def test_used_invitation_cannot_be_reused_by_someone_else(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    token = await _invite(client, tokens, emails, wid, BOB.email)
    assert (await client.post(f"/invitations/{token}/accept", headers=tokens.headers(BOB))).status_code == 200
    impostor = FakeUser(id="user_other", email=BOB.email, name="Other")
    resp = await client.post(f"/invitations/{token}/accept", headers=tokens.headers(impostor))
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "invitation_used"


async def test_invalid_token(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    resp = await client.post("/invitations/not-a-real-token/accept", headers=tokens.headers(BOB))
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "invitation_not_found"


async def test_accept_requires_auth(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    token = await _invite(client, tokens, emails, wid, BOB.email)
    assert (await client.post(f"/invitations/{token}/accept")).status_code == 401
    assert (await client.get(f"/invitations/{token}")).status_code == 401


async def test_cannot_invite_existing_member(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.viewer)
    resp = await client.post(
        f"/workspaces/{wid}/invitations", json={"email": BOB.email}, headers=tokens.headers(ALICE)
    )
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "already_member"


async def test_cannot_invite_as_owner(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    resp = await client.post(
        f"/workspaces/{wid}/invitations",
        json={"email": BOB.email, "role": "owner"},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 422


async def test_reinvite_replaces_previous_token(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    old = await _invite(client, tokens, emails, wid, BOB.email, "viewer")
    new = await _invite(client, tokens, emails, wid, BOB.email, "admin")
    assert (await client.get(f"/invitations/{old}", headers=tokens.headers(BOB))).status_code == 404
    accepted = await client.post(f"/invitations/{new}/accept", headers=tokens.headers(BOB))
    assert accepted.json()["role"] == "admin"


async def test_revoke_invitation(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    token = await _invite(client, tokens, emails, wid, BOB.email)
    pending = (await client.get(f"/workspaces/{wid}/invitations", headers=tokens.headers(ALICE))).json()
    resp = await client.delete(
        f"/workspaces/{wid}/invitations/{pending[0]['id']}", headers=tokens.headers(ALICE)
    )
    assert resp.status_code == 204
    assert (await client.post(f"/invitations/{token}/accept", headers=tokens.headers(BOB))).status_code == 404
    missing = await client.delete(
        f"/workspaces/{wid}/invitations/{uuid.uuid4()}", headers=tokens.headers(ALICE)
    )
    assert missing.status_code == 404


async def test_admin_can_invite_admins(
    client: httpx.AsyncClient, tokens: TokenFactory, emails: FakeEmailSender, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, CAROL, Role.admin)
    await _invite(client, tokens, emails, wid, BOB.email, "admin", actor=CAROL)
