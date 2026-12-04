from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import Role
from app.llm.services import AIServices
from tests.conftest import ALICE, BOB, FakeStorage, TokenFactory, add_member, create_workspace
from tests.helpers import parse_sse
from tests.test_pages import doc
from tests.test_sources_api import process


async def _page(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, user: Any = ALICE, **body: Any
) -> str:
    resp = await client.post(f"/workspaces/{wid}/pages", json=body, headers=tokens.headers(user))
    assert resp.status_code == 201, resp.text
    page_id: str = resp.json()["id"]
    return page_id


async def _share(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, pid: str, visibility: str, user: Any = ALICE
) -> httpx.Response:
    return await client.put(
        f"/workspaces/{wid}/pages/{pid}/sharing",
        json={"visibility": visibility},
        headers=tokens.headers(user),
    )


async def test_private_pages_are_hidden_from_other_members(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)
    alice, bob = tokens.headers(ALICE), tokens.headers(BOB)
    secret = await _page(client, tokens, wid, title="Salary notes", doc=doc("Quietmarker77 numbers"))
    child = await _page(client, tokens, wid, title="Child of secret", parent_id=secret)
    shared = await _page(client, tokens, wid, title="Team page")

    resp = await _share(client, tokens, wid, secret, "private")
    assert resp.status_code == 200 and resp.json() == {"visibility": "private", "share_token": None}

    # Alice still sees everything.
    titles = {p["title"] for p in (await client.get(f"/workspaces/{wid}/pages", headers=alice)).json()}
    assert titles == {"Salary notes", "Child of secret", "Team page"}

    # Bob doesn't see the private page or what's under it, anywhere.
    titles = {p["title"] for p in (await client.get(f"/workspaces/{wid}/pages", headers=bob)).json()}
    assert titles == {"Team page"}
    for pid in (secret, child):
        assert (await client.get(f"/workspaces/{wid}/pages/{pid}", headers=bob)).status_code == 404
    found = (await client.get(f"/workspaces/{wid}/search", params={"q": "Quietmarker77"}, headers=bob)).json()
    assert found["pages"] == []
    assert (await client.put(f"/workspaces/{wid}/favorites/page/{secret}", headers=bob)).status_code == 404
    moved = await client.post(
        f"/workspaces/{wid}/pages/{shared}/move", json={"parent_id": secret}, headers=bob
    )
    assert moved.status_code == 404

    # Only the creator can make a page private.
    resp = await _share(client, tokens, wid, shared, "private", user=BOB)
    assert resp.status_code == 403 and resp.json()["error"]["code"] == "not_page_creator"

    # Back to the workspace: Bob sees it again.
    await _share(client, tokens, wid, secret, "workspace")
    assert (await client.get(f"/workspaces/{wid}/pages/{child}", headers=bob)).status_code == 200


async def test_private_pages_stay_out_of_other_members_answers(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    db: AsyncSession,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)
    pid = await _page(
        client, tokens, wid, title="Plans", doc=doc("The codename is Hushmarker31.", heading="Plans")
    )
    await process(sessionmaker, storage, ai, events, jobs)
    await _share(client, tokens, wid, pid, "private")

    async def ask(user: Any) -> list[dict[str, Any]]:
        h = tokens.headers(user)
        cid = (await client.post(f"/workspaces/{wid}/conversations", json={}, headers=h)).json()["id"]
        resp = await client.post(
            f"/workspaces/{wid}/conversations/{cid}/messages",
            json={"content": "What is the codename Hushmarker31?"},
            headers=h,
        )
        citations: list[dict[str, Any]] = dict(parse_sse(resp.text))["citations"]["citations"]
        return citations

    assert [c["locator"]["page_id"] for c in await ask(ALICE)] == [pid]
    assert await ask(BOB) == []


async def test_public_link(client: httpx.AsyncClient, tokens: TokenFactory, storage: FakeStorage) -> None:
    wid = await create_workspace(client, tokens, ALICE, name="Acme")
    h = tokens.headers(ALICE)
    image = {"type": "image", "attrs": {"assetKey": f"workspaces/{wid}/page-assets/x/a.png", "alt": "chart"}}
    body = {"type": "doc", "content": [*doc("Hello world")["content"], image]}
    pid = await _page(client, tokens, wid, title="Launch plan", icon="rocket", doc=body)

    # Not public yet: no link.
    detail = (await client.get(f"/workspaces/{wid}/pages/{pid}", headers=h)).json()
    assert detail["visibility"] == "workspace" and detail["share_token"] is None

    token = (await _share(client, tokens, wid, pid, "public")).json()["share_token"]
    assert token and len(token) >= 24
    public = await client.get(f"/public/pages/{token}")  # no sign-in
    assert public.status_code == 200, public.text
    data = public.json()
    assert data["title"] == "Launch plan" and data["icon"] == "rocket" and data["workspace_name"] == "Acme"
    shown = data["doc"]["content"][-1]["attrs"]
    assert shown["src"] == f"http://storage.test/workspaces/{wid}/page-assets/x/a.png?get"
    assert "assetKey" not in shown

    # A new link replaces the old one.
    new = (await client.post(f"/workspaces/{wid}/pages/{pid}/sharing/rotate", headers=h)).json()[
        "share_token"
    ]
    assert new != token
    assert (await client.get(f"/public/pages/{token}")).status_code == 404
    assert (await client.get(f"/public/pages/{new}")).status_code == 200

    # Trashing the page or making it non-public ends the link.
    await client.delete(f"/workspaces/{wid}/pages/{pid}", headers=h)
    assert (await client.get(f"/public/pages/{new}")).status_code == 404
    await client.post(f"/workspaces/{wid}/pages/{pid}/restore", headers=h)
    assert (await client.get(f"/public/pages/{new}")).status_code == 200
    await _share(client, tokens, wid, pid, "workspace")
    assert (await client.get(f"/public/pages/{new}")).status_code == 404
    assert (await client.get("/public/pages/not-a-real-token")).status_code == 404


async def test_viewers_cannot_change_sharing(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.viewer)
    pid = await _page(client, tokens, wid, title="Doc")
    assert (await _share(client, tokens, wid, pid, "public", user=BOB)).status_code == 403
