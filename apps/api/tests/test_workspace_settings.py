from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Role
from tests.conftest import ALICE, BOB, CAROL, TokenFactory, add_member, create_workspace
from tests.helpers import parse_sse


async def test_description_starters_and_answer_settings_round_trip(
    client: httpx.AsyncClient, tokens: TokenFactory
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    got = (await client.get(f"/workspaces/{wid}", headers=h)).json()
    assert got["description"] is None
    assert got["starter_questions"] == []
    assert got["answer_settings"] == {"length": "balanced", "language": "auto", "allow_web_search": True}
    assert got["web_search_available"] is True  # the fake provider in tests

    patched = await client.patch(
        f"/workspaces/{wid}",
        json={
            "description": "  Our product research  ",
            "starter_questions": ["What did users ask for?", "What did users ask for?", "Top risks?"],
            "answer_settings": {"length": "brief", "language": "Hindi", "allow_web_search": False},
        },
        headers=h,
    )
    assert patched.status_code == 200, patched.text
    body = patched.json()
    assert body["description"] == "Our product research"
    assert body["starter_questions"] == ["What did users ask for?", "Top risks?"]
    assert body["answer_settings"] == {"length": "brief", "language": "Hindi", "allow_web_search": False}

    # Other fields are left alone by a partial update.
    renamed = (await client.patch(f"/workspaces/{wid}", json={"name": "Lab"}, headers=h)).json()
    assert renamed["description"] == "Our product research"
    assert renamed["answer_settings"]["length"] == "brief"


async def test_settings_validation(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    too_many = await client.patch(
        f"/workspaces/{wid}", json={"starter_questions": [f"Q{i}?" for i in range(6)]}, headers=h
    )
    assert too_many.status_code == 422
    bad_length = await client.patch(
        f"/workspaces/{wid}", json={"answer_settings": {"length": "huge"}}, headers=h
    )
    assert bad_length.status_code == 422


async def test_only_admins_change_settings(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)
    resp = await client.patch(f"/workspaces/{wid}", json={"description": "x"}, headers=tokens.headers(BOB))
    assert resp.status_code == 403


async def test_usage_counts(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.viewer)
    await client.post(f"/workspaces/{wid}/conversations", json={}, headers=tokens.headers(ALICE))
    usage = await client.get(f"/workspaces/{wid}/usage", headers=tokens.headers(BOB))
    assert usage.status_code == 200, usage.text
    assert usage.json() == {
        "sources": 0,
        "sources_ready": 0,
        "passages": 0,
        "storage_bytes": 0,
        "conversations": 1,
        "members": 2,
        "answers_this_month": 0,
        "tokens_this_month": 0,
    }
    outsider = await client.get(f"/workspaces/{wid}/usage", headers=tokens.headers(CAROL))
    assert outsider.status_code == 404


async def test_transfer_ownership(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)

    # Non-owners can't, and the target must be a member.
    assert (
        await client.post(
            f"/workspaces/{wid}/transfer-ownership", json={"user_id": ALICE.id}, headers=tokens.headers(BOB)
        )
    ).status_code == 403
    missing = await client.post(
        f"/workspaces/{wid}/transfer-ownership", json={"user_id": CAROL.id}, headers=tokens.headers(ALICE)
    )
    assert missing.status_code == 404

    resp = await client.post(
        f"/workspaces/{wid}/transfer-ownership", json={"user_id": BOB.id}, headers=tokens.headers(ALICE)
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["owner_id"] == BOB.id
    assert resp.json()["role"] == "admin"

    members = (await client.get(f"/workspaces/{wid}/members", headers=tokens.headers(BOB))).json()["items"]
    roles = {m["user_id"]: m["role"] for m in members}
    assert roles == {ALICE.id: "admin", BOB.id: "owner"}


async def _ask(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, question: str, **extra: Any
) -> list[tuple[str, Any]]:
    h = tokens.headers(ALICE)
    cid = (await client.post(f"/workspaces/{wid}/conversations", json={}, headers=h)).json()["id"]
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{cid}/messages", json={"content": question, **extra}, headers=h
    )
    assert resp.status_code == 200, resp.text
    return [e for e in parse_sse(resp.text) if e[0] != "status"]


async def test_web_search_answer_cites_the_web_page(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    events = await _ask(client, tokens, wid, "What is Webonly007?", web_search=True)
    names = [e for e, _ in events]
    assert names[0] == "retrieval" and names[-2:] == ["done", "suggestions"], events
    retrieval = events[0][1]
    assert retrieval["web_search"] is True
    assert any(c["source_type"] == "web" for c in retrieval["candidates"])
    citations = next(d for e, d in events if e == "citations")["citations"]
    assert citations, events
    web = citations[0]
    assert web["source_type"] == "web"
    assert web["url"] == "https://example.com/web-result"
    assert web["source_id"] is None
    assert "Webonly007" in web["quote"]


async def test_without_web_search_no_web_results(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    events = await _ask(client, tokens, wid, "What is Webonly007?")
    assert events[0][1]["web_search"] is False
    assert all(c["source_type"] != "web" for c in events[0][1]["candidates"])


async def test_web_search_respects_workspace_setting(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await client.patch(
        f"/workspaces/{wid}",
        json={"answer_settings": {"allow_web_search": False}},
        headers=tokens.headers(ALICE),
    )
    events = await _ask(client, tokens, wid, "What is Webonly007?", web_search=True)
    assert events == [
        (
            "error",
            {
                "message": "Web search is turned off in this workspace's settings.",
                "code": "web_search_disabled",
            },
        )
    ]


async def _general_ask(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, question: str
) -> list[tuple[str, Any]]:
    h = tokens.headers(ALICE)
    conv = await client.post(f"/workspaces/{wid}/conversations", json={"source_ids": []}, headers=h)
    assert conv.status_code == 201 and conv.json()["source_ids"] == []
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{conv.json()['id']}/messages", json={"content": question}, headers=h
    )
    assert resp.status_code == 200, resp.text
    return parse_sse(resp.text)


async def test_general_chat_answers_without_sources(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    events = await _general_ask(client, tokens, wid, "What is photosynthesis?")
    retrieval = dict(events)["retrieval"]
    assert retrieval["general"] is True and retrieval["web_search"] is False and retrieval["candidates"] == []
    answer = "".join(d["text"] for e, d in events if e == "token")
    assert "photosynthesis" in answer and "couldn't find" not in answer
    assert dict(events)["citations"]["citations"] == []
    assert [e for e, _ in events][-2:] == ["done", "suggestions"]


async def test_general_chat_searches_the_web_when_needed(
    client: httpx.AsyncClient, tokens: TokenFactory
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    events = await _general_ask(client, tokens, wid, "What is the latest news about Webonly007?")
    assert dict(events)["retrieval"]["web_search"] is True
    citations = dict(events)["citations"]["citations"]
    assert citations and citations[0]["url"] == "https://example.com/web-result"

    # Not when the workspace has turned web search off.
    await client.patch(
        f"/workspaces/{wid}",
        json={"answer_settings": {"allow_web_search": False}},
        headers=tokens.headers(ALICE),
    )
    events = await _general_ask(client, tokens, wid, "What is the latest news about Webonly007?")
    assert dict(events)["retrieval"]["web_search"] is False
