import base64
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Role
from tests.conftest import ALICE, BOB, CAROL, DAVE, TokenFactory, add_member, create_workspace
from tests.test_pages import doc

SECRET = "s" * 40
with_secret = pytest.mark.parametrize("settings_overrides", [{"collab_secret": SECRET}])
H = {"X-Collab-Secret": SECRET}


async def _setup(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> tuple[str, str]:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)
    await add_member(db, wid, CAROL, Role.viewer)
    resp = await client.post(
        f"/workspaces/{wid}/pages", json={"title": "Spec", "doc": doc("Start")}, headers=tokens.headers(ALICE)
    )
    return wid, resp.json()["id"]


async def _authorize(client: httpx.AsyncClient, tokens: TokenFactory, user: Any, pid: str) -> httpx.Response:
    return await client.post(
        "/internal/collab/authorize", json={"token": tokens.make(user), "page_id": pid}, headers=H
    )


@with_secret
async def test_authorize(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> None:
    wid, pid = await _setup(client, tokens, db)
    ok = await _authorize(client, tokens, BOB, pid)
    assert ok.status_code == 200, ok.text
    assert ok.json() == {
        "page_id": pid,
        "workspace_id": wid,
        "read_only": False,
        "user": {"id": BOB.id, "name": "Bob", "email": BOB.email, "image": None},
    }
    assert (await _authorize(client, tokens, CAROL, pid)).json()["read_only"] is True  # viewer
    assert (await _authorize(client, tokens, DAVE, pid)).status_code == 404  # not a member

    # Private pages: only the creator.
    await client.put(
        f"/workspaces/{wid}/pages/{pid}/sharing",
        json={"visibility": "private"},
        headers=tokens.headers(ALICE),
    )
    assert (await _authorize(client, tokens, BOB, pid)).status_code == 404
    assert (await _authorize(client, tokens, ALICE, pid)).status_code == 200

    # Bad tokens and a wrong secret are refused.
    bad = await client.post("/internal/collab/authorize", json={"token": "x.y.z", "page_id": pid}, headers=H)
    assert bad.status_code == 401
    wrong = await client.post(
        "/internal/collab/authorize",
        json={"token": tokens.make(ALICE), "page_id": pid},
        headers={"X-Collab-Secret": "nope"},
    )
    assert wrong.status_code == 401


@with_secret
async def test_state_round_trip_and_versions(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid, pid = await _setup(client, tokens, db)
    loaded = (await client.get(f"/internal/collab/pages/{pid}/state", headers=H)).json()
    assert loaded["yjs_state"] is None and loaded["doc"] == doc("Start")  # seed from the JSON

    state = base64.b64encode(b"\x01\x02yjs-update").decode()
    resp = await client.put(
        f"/internal/collab/pages/{pid}/state",
        json={"yjs_state": state, "doc": doc("Edited together"), "user_id": BOB.id},
        headers=H,
    )
    assert resp.status_code == 204, resp.text
    loaded = (await client.get(f"/internal/collab/pages/{pid}/state", headers=H)).json()
    assert loaded == {"yjs_state": state, "doc": doc("Edited together")}

    # The page shows the saved content; the state before the edits was kept as a version.
    page = (await client.get(f"/workspaces/{wid}/pages/{pid}", headers=tokens.headers(ALICE))).json()
    assert page["doc"] == doc("Edited together")
    versions = (
        await client.get(f"/workspaces/{wid}/pages/{pid}/versions", headers=tokens.headers(ALICE))
    ).json()
    assert [v["reason"] for v in versions] == ["auto"]

    # A REST save (no collaborative state) resets it, so the collab server starts from the JSON.
    await client.put(
        f"/workspaces/{wid}/pages/{pid}/content", json={"doc": doc("Via REST")}, headers=tokens.headers(ALICE)
    )
    loaded = (await client.get(f"/internal/collab/pages/{pid}/state", headers=H)).json()
    assert loaded == {"yjs_state": None, "doc": doc("Via REST")}

    bad = await client.put(
        f"/internal/collab/pages/{pid}/state",
        json={"yjs_state": "not base64!", "doc": doc("x"), "user_id": BOB.id},
        headers=H,
    )
    assert bad.status_code == 400


@with_secret
async def test_ai_edit_versions(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> None:
    wid, pid = await _setup(client, tokens, db)
    h = tokens.headers(ALICE)
    resp = await client.post(
        f"/workspaces/{wid}/pages/{pid}/versions", params={"reason": "ai_edit"}, headers=h
    )
    assert resp.status_code == 201 and resp.json()["reason"] == "ai_edit"
    bad = await client.post(f"/workspaces/{wid}/pages/{pid}/versions", params={"reason": "auto"}, headers=h)
    assert bad.status_code == 422


@pytest.mark.parametrize("settings_overrides", [{"collab_secret": ""}])
async def test_internal_endpoints_are_off_without_a_secret(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    _, pid = await _setup(client, tokens, db)
    assert (await client.get(f"/internal/collab/pages/{pid}/state", headers=H)).status_code == 404
