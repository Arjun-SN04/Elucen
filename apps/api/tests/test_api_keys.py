"""Workspace API keys and the public API they authenticate."""

from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.jobs import RecordingJobQueue
from app.db.models import ApiKey, Role
from app.services.api_keys import hash_key
from tests.conftest import ALICE, BOB, CAROL, TokenFactory, add_member, create_workspace
from tests.test_chat_api import ready_workspace  # noqa: F401  (fixture)


async def make_key(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, user: Any = ALICE
) -> dict[str, Any]:
    resp = await client.post(
        f"/workspaces/{wid}/api-keys", json={"name": "Zapier"}, headers=tokens.headers(user)
    )
    assert resp.status_code == 201, resp.text
    data: dict[str, Any] = resp.json()
    return data


def bearer(key: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {key}"}


async def test_keys_are_hashed_shown_once_and_admin_only(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)
    created = await make_key(client, tokens, wid)
    key = created["key"]
    assert key.startswith(created["prefix"] + "_") and created["prefix"].startswith("elk_")

    stored = await db.scalar(select(ApiKey).where(ApiKey.prefix == created["prefix"]))
    assert stored is not None and stored.key_hash == hash_key(key) and key not in stored.key_hash

    listed = (await client.get(f"/workspaces/{wid}/api-keys", headers=tokens.headers(ALICE))).json()
    assert [k["prefix"] for k in listed] == [created["prefix"]] and "key" not in listed[0]

    # Editors can't manage keys.
    assert (await client.get(f"/workspaces/{wid}/api-keys", headers=tokens.headers(BOB))).status_code == 403
    resp = await client.post(f"/workspaces/{wid}/api-keys", json={"name": "x"}, headers=tokens.headers(BOB))
    assert resp.status_code == 403

    me = await client.get("/api/me", headers=bearer(key))
    assert me.status_code == 200
    assert me.json() == {
        "workspace_id": wid,
        "workspace_name": "Team",
        "key_name": "Zapier",
        "key_prefix": created["prefix"],
        "role": "owner",
    }
    await db.refresh(stored)
    assert stored.last_used_at is not None

    # Revoked, the key stops working.
    revoked = await client.delete(
        f"/workspaces/{wid}/api-keys/{created['id']}", headers=tokens.headers(ALICE)
    )
    assert revoked.json()["revoked_at"] is not None
    resp = await client.get("/api/me", headers=bearer(key))
    assert resp.status_code == 401


async def test_bad_keys_and_session_tokens_are_refused(
    client: httpx.AsyncClient, tokens: TokenFactory
) -> None:
    await create_workspace(client, tokens, ALICE)
    assert (await client.get("/api/me")).status_code == 401
    assert (await client.get("/api/me", headers=bearer("elk_00000000_nope"))).status_code == 401
    # A sign-in token isn't an API key.
    assert (await client.get("/api/me", headers=tokens.headers(ALICE))).status_code == 401


async def test_key_acts_with_its_creators_current_role(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession, jobs: RecordingJobQueue
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.admin)
    key = (await make_key(client, tokens, wid, BOB))["key"]

    added = await client.post(
        "/api/sources", json={"kind": "link", "url": "https://example.com/a"}, headers=bearer(key)
    )
    assert added.status_code == 201, added.text
    assert added.json()["workspace_id"] == wid and added.json()["status"] == "pending"
    assert [str(j) for j in jobs.ingest] == [added.json()["id"]]
    got = await client.get(f"/api/sources/{added.json()['id']}", headers=bearer(key))
    assert got.status_code == 200
    listed = (await client.get("/api/sources", headers=bearer(key))).json()
    assert [s["id"] for s in listed["items"]] == [added.json()["id"]]

    # Demoted to viewer: reading works, adding doesn't.
    member = f"/workspaces/{wid}/members/{BOB.id}"
    assert (
        await client.patch(member, json={"role": "viewer"}, headers=tokens.headers(ALICE))
    ).status_code == 200
    resp = await client.post(
        "/api/sources", json={"kind": "link", "url": "https://example.com/b"}, headers=bearer(key)
    )
    assert resp.status_code == 403
    assert (await client.get("/api/sources", headers=bearer(key))).status_code == 200

    # Removed from the workspace: the key is dead.
    assert (await client.delete(member, headers=tokens.headers(ALICE))).status_code == 204
    assert (await client.get("/api/sources", headers=bearer(key))).status_code == 401


async def test_keys_only_see_their_workspace(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    mine = await create_workspace(client, tokens, ALICE)
    theirs = await create_workspace(client, tokens, CAROL)
    other = await client.post(
        f"/workspaces/{theirs}/sources",
        json={"kind": "link", "url": "https://example.com/carol"},
        headers=tokens.headers(CAROL),
    )
    key = (await make_key(client, tokens, mine))["key"]
    assert (await client.get(f"/api/sources/{other.json()['id']}", headers=bearer(key))).status_code == 404
    assert (await client.get("/api/sources", headers=bearer(key))).json()["items"] == []
    # Another workspace's keys can't be revoked from here.
    their_key = await make_key(client, tokens, theirs, CAROL)
    resp = await client.delete(
        f"/workspaces/{mine}/api-keys/{their_key['id']}", headers=tokens.headers(ALICE)
    )
    assert resp.status_code == 404


async def test_ask_returns_a_cited_answer_and_continues_conversations(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready_workspace: dict[str, Any],  # noqa: F811
) -> None:
    wid = ready_workspace["wid"]
    key = (await make_key(client, tokens, wid))["key"]
    resp = await client.post(
        "/api/ask", json={"question": "Which page mentions Marker007?"}, headers=bearer(key)
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "Marker007" in data["answer"] and data["model"] == "fake/chat"
    assert data["citations"][0]["source_id"] == ready_workspace["pdf"]
    assert data["citations"][0]["locator"]["page"] == 7

    # The exchange is saved as the creator's conversation, and can be continued.
    detail = (
        await client.get(
            f"/workspaces/{wid}/conversations/{data['conversation_id']}", headers=tokens.headers(ALICE)
        )
    ).json()
    assert detail["messages"][1]["id"] == data["message_id"]
    follow = await client.post(
        "/api/ask",
        json={"question": "And Marker003?", "conversation_id": data["conversation_id"]},
        headers=bearer(key),
    )
    assert follow.status_code == 200 and follow.json()["conversation_id"] == data["conversation_id"]

    bad_scope = await client.post(
        "/api/ask",
        json={"question": "Hi?", "source_ids": ["00000000-0000-0000-0000-000000000000"]},
        headers=bearer(key),
    )
    assert bad_scope.status_code == 400 and bad_scope.json()["error"]["code"] == "invalid_scope"


@pytest.mark.parametrize("settings_overrides", [{"api_rate_limit_per_minute": 2}])
async def test_api_is_rate_limited_per_key(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    first, second = (await make_key(client, tokens, wid))["key"], (await make_key(client, tokens, wid))["key"]
    codes = [(await client.get("/api/me", headers=bearer(first))).status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    # Each key has its own allowance.
    assert (await client.get("/api/me", headers=bearer(second))).status_code == 200
