"""A user must never read or modify another workspace's data.

Non-members get 404 (not 403) on every workspace-scoped endpoint, so even the
existence of a workspace id is not revealed."""

import uuid

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Role, Workspace, WorkspaceMember
from tests.conftest import ALICE, BOB, CAROL, TokenFactory, add_member, create_workspace

WORKSPACE_ENDPOINTS: list[tuple[str, str, dict[str, object] | None]] = [
    ("GET", "/workspaces/{wid}", None),
    ("PATCH", "/workspaces/{wid}", {"name": "pwned"}),
    ("DELETE", "/workspaces/{wid}", None),
    ("GET", "/workspaces/{wid}/members", None),
    ("PATCH", "/workspaces/{wid}/members/{uid}", {"role": "viewer"}),
    ("DELETE", "/workspaces/{wid}/members/{uid}", None),
    ("POST", "/workspaces/{wid}/invitations", {"email": "x@example.com", "role": "viewer"}),
    ("GET", "/workspaces/{wid}/invitations", None),
    ("DELETE", "/workspaces/{wid}/invitations/{iid}", None),
]


@pytest.mark.parametrize(("method", "path", "body"), WORKSPACE_ENDPOINTS)
async def test_non_member_gets_404_everywhere(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    db: AsyncSession,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    wid = await create_workspace(client, tokens, ALICE, "Alice private")
    await add_member(db, wid, CAROL, Role.editor)
    inv = await client.post(
        f"/workspaces/{wid}/invitations", json={"email": "z@example.com"}, headers=tokens.headers(ALICE)
    )
    url = path.format(wid=wid, uid=CAROL.id, iid=inv.json()["id"])

    resp = await client.request(method, url, json=body, headers=tokens.headers(BOB))
    assert resp.status_code == 404, (method, url, resp.text)
    assert resp.json()["error"]["code"] == "not_found"

    # Nothing changed.
    ws = await db.get(Workspace, uuid.UUID(wid), populate_existing=True)
    assert ws is not None and ws.name == "Alice private"
    roles: dict[str, Role] = dict(
        (
            await db.execute(
                select(WorkspaceMember.user_id, WorkspaceMember.role).where(
                    WorkspaceMember.workspace_id == uuid.UUID(wid)
                )
            )
        ).all()
    )
    assert roles == {ALICE.id: Role.owner, CAROL.id: Role.editor}


async def test_unknown_workspace_is_404(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    resp = await client.get(f"/workspaces/{uuid.uuid4()}", headers=tokens.headers(ALICE))
    assert resp.status_code == 404


async def test_list_only_shows_own_workspaces(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    alice_ws = await create_workspace(client, tokens, ALICE, "A")
    bob_ws = await create_workspace(client, tokens, BOB, "B")
    alice_ids = {
        w["id"] for w in (await client.get("/workspaces", headers=tokens.headers(ALICE))).json()["items"]
    }
    bob_ids = {
        w["id"] for w in (await client.get("/workspaces", headers=tokens.headers(BOB))).json()["items"]
    }
    assert alice_ws in alice_ids and bob_ws not in alice_ids
    assert bob_ws in bob_ids and alice_ws not in bob_ids


async def test_members_of_one_workspace_cannot_touch_members_of_another(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    """Bob is admin of his own workspace; he must not be able to use that role
    against Alice's workspace by mixing ids."""
    alice_ws = await create_workspace(client, tokens, ALICE, "A")
    bob_ws = await create_workspace(client, tokens, BOB, "B")
    await add_member(db, alice_ws, CAROL, Role.viewer)
    resp = await client.delete(f"/workspaces/{bob_ws}/members/{CAROL.id}", headers=tokens.headers(BOB))
    assert resp.status_code == 404  # Carol isn't a member of Bob's workspace
    member = await db.get(WorkspaceMember, (uuid.UUID(alice_ws), CAROL.id))
    assert member is not None


async def test_invitation_ids_are_workspace_scoped(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    alice_ws = await create_workspace(client, tokens, ALICE, "A")
    bob_ws = await create_workspace(client, tokens, BOB, "B")
    inv = await client.post(
        f"/workspaces/{alice_ws}/invitations", json={"email": "z@example.com"}, headers=tokens.headers(ALICE)
    )
    resp = await client.delete(
        f"/workspaces/{bob_ws}/invitations/{inv.json()['id']}", headers=tokens.headers(BOB)
    )
    assert resp.status_code == 404
    pending = await client.get(f"/workspaces/{alice_ws}/invitations", headers=tokens.headers(ALICE))
    assert [i["id"] for i in pending.json()] == [inv.json()["id"]]
