from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import Role
from app.llm.services import AIServices
from tests.conftest import ALICE, BOB, CAROL, FakeStorage, TokenFactory, add_member, create_workspace
from tests.helpers import parse_sse
from tests.test_sources_api import process


def doc(*paragraphs: str, heading: str | None = None, mention: str | None = None) -> dict[str, Any]:
    content: list[dict[str, Any]] = []
    if heading:
        content.append(
            {"type": "heading", "attrs": {"level": 2}, "content": [{"type": "text", "text": heading}]}
        )
    for p in paragraphs:
        content.append({"type": "paragraph", "content": [{"type": "text", "text": p}]})
    if mention:
        content.append(
            {
                "type": "paragraph",
                "content": [{"type": "mention", "attrs": {"id": mention, "label": "Linked", "kind": "page"}}],
            }
        )
    return {"type": "doc", "content": content}


async def _new(client: httpx.AsyncClient, tokens: TokenFactory, wid: str, **body: Any) -> dict[str, Any]:
    resp = await client.post(f"/workspaces/{wid}/pages", json=body, headers=tokens.headers(ALICE))
    assert resp.status_code == 201, resp.text
    page: dict[str, Any] = resp.json()
    return page


async def test_tree_ordering_and_moves(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    a = await _new(client, tokens, wid, title="A")
    b = await _new(client, tokens, wid, title="B", icon="📘")
    child = await _new(client, tokens, wid, title="Child", parent_id=a["id"])
    assert child["ancestors"] == [{"id": a["id"], "title": "A", "icon": None}]

    def order(pages: list[dict[str, Any]], parent: str | None) -> list[str]:
        return [
            p["title"]
            for p in sorted((p for p in pages if p["parent_id"] == parent), key=lambda p: p["position"])
        ]

    pages = (await client.get(f"/workspaces/{wid}/pages", headers=h)).json()
    assert order(pages, None) == ["A", "B"] and order(pages, a["id"]) == ["Child"]

    # B before A, then Child to the top level between B and A.
    await client.post(f"/workspaces/{wid}/pages/{b['id']}/move", json={"before_id": a["id"]}, headers=h)
    moved = await client.post(
        f"/workspaces/{wid}/pages/{child['id']}/move",
        json={"after_id": b["id"], "before_id": a["id"]},
        headers=h,
    )
    assert moved.status_code == 200, moved.text
    pages = (await client.get(f"/workspaces/{wid}/pages", headers=h)).json()
    assert order(pages, None) == ["B", "Child", "A"]

    # A page can't go inside itself or its descendants.
    await client.post(f"/workspaces/{wid}/pages/{child['id']}/move", json={"parent_id": a["id"]}, headers=h)
    cycle = await client.post(
        f"/workspaces/{wid}/pages/{a['id']}/move", json={"parent_id": child["id"]}, headers=h
    )
    assert cycle.status_code == 400 and cycle.json()["error"]["code"] == "invalid_move"


async def test_content_backlinks_and_versions(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    target = await _new(client, tokens, wid, title="Glossary")
    page = await _new(client, tokens, wid, title="Notes")
    saved = await client.put(
        f"/workspaces/{wid}/pages/{page['id']}/content",
        json={"doc": doc("First draft.", mention=target["id"])},
        headers=h,
    )
    assert saved.status_code == 200, saved.text
    detail = (await client.get(f"/workspaces/{wid}/pages/{page['id']}", headers=h)).json()
    assert detail["doc"]["content"][0]["content"][0]["text"] == "First draft."
    backlinks = (await client.get(f"/workspaces/{wid}/pages/{target['id']}", headers=h)).json()["backlinks"]
    assert backlinks == [{"id": page["id"], "title": "Notes", "icon": None}]

    # A manual version, an edit, then restoring the version brings the old text back.
    version = (await client.post(f"/workspaces/{wid}/pages/{page['id']}/versions", headers=h)).json()
    await client.put(
        f"/workspaces/{wid}/pages/{page['id']}/content", json={"doc": doc("Second draft.")}, headers=h
    )
    restored = await client.post(
        f"/workspaces/{wid}/pages/{page['id']}/versions/{version['id']}/restore", headers=h
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["doc"]["content"][0]["content"][0]["text"] == "First draft."
    reasons = [
        v["reason"]
        for v in (await client.get(f"/workspaces/{wid}/pages/{page['id']}/versions", headers=h)).json()
    ]
    assert "restore" in reasons and "manual" in reasons

    bad = await client.put(
        f"/workspaces/{wid}/pages/{page['id']}/content", json={"doc": {"type": "x"}}, headers=h
    )
    assert bad.status_code == 400


async def test_trash_restore_and_delete_forever(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    parent = await _new(client, tokens, wid, title="Parent")
    child = await _new(client, tokens, wid, title="Child", parent_id=parent["id"])
    assert (await client.delete(f"/workspaces/{wid}/pages/{parent['id']}", headers=h)).status_code == 204
    assert (await client.get(f"/workspaces/{wid}/pages", headers=h)).json() == []
    trash = (await client.get(f"/workspaces/{wid}/pages/trash", headers=h)).json()
    assert [p["title"] for p in trash] == ["Parent"]  # the child went with it

    await client.post(f"/workspaces/{wid}/pages/{parent['id']}/restore", headers=h)
    titles = {p["title"] for p in (await client.get(f"/workspaces/{wid}/pages", headers=h)).json()}
    assert titles == {"Parent", "Child"}

    # Deleting forever needs the trash first.
    early = await client.delete(f"/workspaces/{wid}/pages/{child['id']}/forever", headers=h)
    assert early.status_code == 400
    await client.delete(f"/workspaces/{wid}/pages/{child['id']}", headers=h)
    assert (
        await client.delete(f"/workspaces/{wid}/pages/{child['id']}/forever", headers=h)
    ).status_code == 204
    assert (await client.get(f"/workspaces/{wid}/pages/{child['id']}", headers=h)).status_code == 404


async def test_roles_and_isolation(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    page = await _new(client, tokens, wid, title="Private")
    await add_member(db, wid, BOB, Role.viewer)
    viewer = tokens.headers(BOB)
    assert (await client.get(f"/workspaces/{wid}/pages/{page['id']}", headers=viewer)).status_code == 200
    assert (
        await client.patch(f"/workspaces/{wid}/pages/{page['id']}", json={"title": "x"}, headers=viewer)
    ).status_code == 403
    assert (await client.post(f"/workspaces/{wid}/pages", json={}, headers=viewer)).status_code == 403
    outsider = tokens.headers(CAROL)
    assert (await client.get(f"/workspaces/{wid}/pages/{page['id']}", headers=outsider)).status_code == 404


async def test_favorites(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    page = await _new(client, tokens, wid, title="Pinned")
    assert (await client.put(f"/workspaces/{wid}/favorites/page/{page['id']}", headers=h)).status_code == 204
    assert (await client.put(f"/workspaces/{wid}/favorites/page/{page['id']}", headers=h)).status_code == 204
    favs = (await client.get(f"/workspaces/{wid}/favorites", headers=h)).json()
    assert [(f["target_type"], f["target_id"]) for f in favs] == [("page", page["id"])]
    await client.delete(f"/workspaces/{wid}/favorites/page/{page['id']}", headers=h)
    assert (await client.get(f"/workspaces/{wid}/favorites", headers=h)).json() == []
    missing = await client.put(f"/workspaces/{wid}/favorites/page/{wid}", headers=h)
    assert missing.status_code == 404


async def test_pages_are_indexed_and_cited_in_chat(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    page = await _new(client, tokens, wid, title="Team notes")
    await client.put(
        f"/workspaces/{wid}/pages/{page['id']}/content",
        json={"doc": doc("Our launch codename is Pagemarker042.", heading="Launch")},
        headers=h,
    )
    assert jobs.ingest  # queued for indexing
    await process(sessionmaker, storage, ai, events, jobs)

    # The page's hidden source doesn't show up as a source.
    assert (await client.get(f"/workspaces/{wid}/sources", headers=h)).json()["items"] == []

    cid = (await client.post(f"/workspaces/{wid}/conversations", json={}, headers=h)).json()["id"]
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{cid}/messages",
        json={"content": "What is the launch codename Pagemarker042?"},
        headers=h,
    )
    citations = dict(parse_sse(resp.text))["citations"]["citations"]
    assert citations and citations[0]["source_type"] == "page"
    assert citations[0]["locator"]["page_id"] == page["id"]

    # Trashing the page removes it from answers.
    await client.delete(f"/workspaces/{wid}/pages/{page['id']}", headers=h)
    cid2 = (await client.post(f"/workspaces/{wid}/conversations", json={}, headers=h)).json()["id"]
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{cid2}/messages",
        json={"content": "What is the launch codename Pagemarker042?"},
        headers=h,
    )
    assert dict(parse_sse(resp.text))["citations"]["citations"] == []


async def test_page_ai_write_ask_and_roles(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    page = await _new(client, tokens, wid, title="Notes")
    await client.put(
        f"/workspaces/{wid}/pages/{page['id']}/content",
        json={"doc": doc("Elucen answers from sources. It cites pages.")},
        headers=h,
    )
    resp = await client.post(
        f"/workspaces/{wid}/pages/{page['id']}/ai/write",
        json={"action": "shorten", "text": "A long sentence here."},
        headers=h,
    )
    assert resp.status_code == 200, resp.text
    events = parse_sse(resp.text)
    assert [e for e, _ in events][-1] == "done"
    assert dict(events)["done"]["text"].startswith("Rewritten: A long sentence here.")

    ask = await client.post(
        f"/workspaces/{wid}/pages/{page['id']}/ai/ask", json={"question": "What is this?"}, headers=h
    )
    assert dict(parse_sse(ask.text))["done"]["text"] == "From this page: Elucen answers from sources."

    bad = await client.post(
        f"/workspaces/{wid}/pages/{page['id']}/ai/write", json={"action": "nope", "text": "x"}, headers=h
    )
    assert bad.status_code == 422

    # Viewers can ask about a page but not use the writing tools.
    await add_member(db, wid, BOB, Role.viewer)
    viewer = tokens.headers(BOB)
    denied = await client.post(
        f"/workspaces/{wid}/pages/{page['id']}/ai/write", json={"action": "fix", "text": "x"}, headers=viewer
    )
    assert denied.status_code == 403
    allowed = await client.post(
        f"/workspaces/{wid}/pages/{page['id']}/ai/ask", json={"question": "Hi?"}, headers=viewer
    )
    assert allowed.status_code == 200


async def test_page_ai_draft_cites_sources(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    from tests.helpers import make_pdf
    from tests.test_sources_api import upload

    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    await upload(client, tokens, storage, wid, make_pdf(pages=3), filename="guide.pdf")
    await process(sessionmaker, storage, ai, events, jobs)
    page = await _new(client, tokens, wid, title="Report")
    resp = await client.post(
        f"/workspaces/{wid}/pages/{page['id']}/ai/draft",
        json={"prompt": "What mentions Marker002?"},
        headers=h,
    )
    assert resp.status_code == 200, resp.text
    events_ = parse_sse(resp.text)
    names = [e for e, _ in events_]
    assert names[0] == "retrieval" and names[-2:] == ["citations", "done"], names
    citations = dict(events_)["citations"]["citations"]
    assert citations and citations[0]["source_type"] == "pdf"
    assert "[" in dict(events_)["done"]["text"]
