import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Role, Workspace
from tests.conftest import ALICE, BOB, CAROL, DAVE, FakeUser, TokenFactory, add_member, create_workspace

ROLE_USERS = {Role.admin: BOB, Role.editor: CAROL, Role.viewer: DAVE}


@pytest.fixture
async def team(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> str:
    """Workspace with alice=owner, bob=admin, carol=editor, dave=viewer."""
    wid = await create_workspace(client, tokens, ALICE, "Team")
    for role, user in ROLE_USERS.items():
        await add_member(db, wid, user, role)
    return wid


def user_for(role: Role) -> FakeUser:
    return ALICE if role == Role.owner else ROLE_USERS[role]


# (method, path, body, minimum role, success status)
MATRIX: list[tuple[str, str, dict[str, object] | None, Role, int]] = [
    ("GET", "/workspaces/{wid}", None, Role.viewer, 200),
    ("GET", "/workspaces/{wid}/members", None, Role.viewer, 200),
    ("PATCH", "/workspaces/{wid}", {"name": "Renamed"}, Role.admin, 200),
    (
        "POST",
        "/workspaces/{wid}/invitations",
        {"email": "new@example.com", "role": "viewer"},
        Role.admin,
        201,
    ),
    ("GET", "/workspaces/{wid}/invitations", None, Role.admin, 200),
    ("DELETE", "/workspaces/{wid}", None, Role.owner, 204),
]


@pytest.mark.parametrize("actor", list(Role))
@pytest.mark.parametrize(("method", "path", "body", "minimum", "ok"), MATRIX)
async def test_role_matrix(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    team: str,
    actor: Role,
    method: str,
    path: str,
    body: dict[str, object] | None,
    minimum: Role,
    ok: int,
) -> None:
    resp = await client.request(
        method, path.format(wid=team), json=body, headers=tokens.headers(user_for(actor))
    )
    expected = ok if actor.at_least(minimum) else 403
    assert resp.status_code == expected, (actor, method, path, resp.text)
    if expected == 403:
        assert resp.json()["error"]["code"] == "forbidden"


async def test_get_workspace_reports_callers_role(
    client: httpx.AsyncClient, tokens: TokenFactory, team: str
) -> None:
    for role in Role:
        resp = await client.get(f"/workspaces/{team}", headers=tokens.headers(user_for(role)))
        assert resp.json()["role"] == role.value


async def test_members_list(client: httpx.AsyncClient, tokens: TokenFactory, team: str) -> None:
    resp = await client.get(f"/workspaces/{team}/members", headers=tokens.headers(DAVE))
    members = {m["user_id"]: m for m in resp.json()["items"]}
    assert set(members) == {ALICE.id, BOB.id, CAROL.id, DAVE.id}
    assert members[BOB.id]["role"] == "admin"
    assert members[ALICE.id]["email"] == ALICE.email


async def _set_role(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, actor: FakeUser, target: FakeUser, role: str
) -> httpx.Response:
    return await client.patch(
        f"/workspaces/{wid}/members/{target.id}", json={"role": role}, headers=tokens.headers(actor)
    )


async def test_admin_can_manage_lower_roles(
    client: httpx.AsyncClient, tokens: TokenFactory, team: str
) -> None:
    resp = await _set_role(client, tokens, team, BOB, CAROL, "viewer")
    assert resp.status_code == 200
    assert resp.json()["role"] == "viewer"
    assert (await _set_role(client, tokens, team, BOB, DAVE, "admin")).status_code == 200


async def test_admin_cannot_touch_owner_or_grant_owner(
    client: httpx.AsyncClient, tokens: TokenFactory, team: str
) -> None:
    assert (await _set_role(client, tokens, team, BOB, ALICE, "viewer")).status_code == 403
    assert (await _set_role(client, tokens, team, BOB, CAROL, "owner")).status_code == 403
    resp = await client.delete(f"/workspaces/{team}/members/{ALICE.id}", headers=tokens.headers(BOB))
    assert resp.status_code == 403


async def test_admin_cannot_manage_other_admins(
    client: httpx.AsyncClient, tokens: TokenFactory, team: str, db: AsyncSession
) -> None:
    other_admin = FakeUser(id="user_eve", email="eve@example.com", name="Eve")
    await add_member(db, team, other_admin, Role.admin)
    assert (await _set_role(client, tokens, team, BOB, other_admin, "viewer")).status_code == 403
    resp = await client.delete(f"/workspaces/{team}/members/{other_admin.id}", headers=tokens.headers(BOB))
    assert resp.status_code == 403


async def test_editor_cannot_manage_members(
    client: httpx.AsyncClient, tokens: TokenFactory, team: str
) -> None:
    assert (await _set_role(client, tokens, team, CAROL, DAVE, "editor")).status_code == 403
    resp = await client.delete(f"/workspaces/{team}/members/{DAVE.id}", headers=tokens.headers(CAROL))
    assert resp.status_code == 403


async def test_any_member_can_leave(client: httpx.AsyncClient, tokens: TokenFactory, team: str) -> None:
    resp = await client.delete(f"/workspaces/{team}/members/{DAVE.id}", headers=tokens.headers(DAVE))
    assert resp.status_code == 204
    assert (await client.get(f"/workspaces/{team}", headers=tokens.headers(DAVE))).status_code == 404


async def test_last_owner_cannot_leave_or_be_demoted(
    client: httpx.AsyncClient, tokens: TokenFactory, team: str
) -> None:
    resp = await client.delete(f"/workspaces/{team}/members/{ALICE.id}", headers=tokens.headers(ALICE))
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "last_owner"
    resp = await _set_role(client, tokens, team, ALICE, ALICE, "admin")
    assert resp.status_code == 409


async def test_ownership_transfer(
    client: httpx.AsyncClient, tokens: TokenFactory, team: str, db: AsyncSession
) -> None:
    assert (await _set_role(client, tokens, team, ALICE, BOB, "owner")).status_code == 200
    assert (await _set_role(client, tokens, team, ALICE, ALICE, "admin")).status_code == 200
    ws = await db.get(Workspace, uuid.UUID(team), populate_existing=True)
    assert ws is not None and ws.owner_id == BOB.id
    # Alice (now admin) can no longer delete the workspace.
    assert (await client.delete(f"/workspaces/{team}", headers=tokens.headers(ALICE))).status_code == 403


async def test_unknown_member_is_404(client: httpx.AsyncClient, tokens: TokenFactory, team: str) -> None:
    resp = await client.patch(
        f"/workspaces/{team}/members/nobody", json={"role": "viewer"}, headers=tokens.headers(ALICE)
    )
    assert resp.status_code == 404
