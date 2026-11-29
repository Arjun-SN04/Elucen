from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import Role, UsageEvent
from app.llm.services import AIServices
from tests.conftest import ALICE, BOB, CAROL, FakeStorage, TokenFactory, add_member, create_workspace
from tests.helpers import make_docx, make_pdf, parse_sse
from tests.test_sources_api import process, upload


@pytest.fixture
async def ready_workspace(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> dict[str, Any]:
    """Alice's workspace with a processed 10-page PDF and a DOCX."""
    wid = await create_workspace(client, tokens, ALICE)
    pdf = await upload(client, tokens, storage, wid, make_pdf(pages=10), filename="field-guide.pdf")
    report = await upload(client, tokens, storage, wid, make_docx(), filename="report.docx")
    await process(sessionmaker, storage, ai, events, jobs)
    return {"wid": wid, "pdf": pdf["id"], "report": report["id"]}


async def _new_conversation(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, user: Any = ALICE, **body: Any
) -> dict[str, Any]:
    resp = await client.post(f"/workspaces/{wid}/conversations", json=body, headers=tokens.headers(user))
    assert resp.status_code == 201, resp.text
    conversation: dict[str, Any] = resp.json()
    return conversation


async def _ask(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, cid: str, question: str, user: Any = ALICE
) -> list[tuple[str, Any]]:
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{cid}/messages",
        json={"content": question},
        headers=tokens.headers(user),
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("text/event-stream")
    # Progress `status` events are checked in their own test.
    return [e for e in parse_sse(resp.text) if e[0] != "status"]


async def test_answer_streams_with_citations_to_the_right_page(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any], db: AsyncSession
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid)
    assert conversation["title"] == "New chat" and conversation["source_ids"] is None

    events = await _ask(client, tokens, wid, conversation["id"], "Which page mentions Marker007?")
    names = [name for name, _ in events]
    assert names[0] == "retrieval"
    assert names[-3:] == ["citations", "done", "suggestions"]
    assert "token" in names

    retrieval = events[0][1]
    assert retrieval["candidates"] and all(c["source_title"] for c in retrieval["candidates"])
    answer = "".join(data["text"] for name, data in events if name == "token")
    assert "Marker007" in answer and "[" in answer
    citations = dict(events)["citations"]["citations"]
    assert len(citations) == 1
    cited = citations[0]
    assert cited["source_id"] == ready_workspace["pdf"]
    # Narrowed to the sentence that supports the answer, so it opens exactly page 7.
    assert cited["locator"]["page"] == 7 and "page_end" not in cited["locator"]
    assert "Marker007" in cited["quote"]
    done = dict(events)["done"]

    detail = (
        await client.get(
            f"/workspaces/{wid}/conversations/{conversation['id']}", headers=tokens.headers(ALICE)
        )
    ).json()
    assert detail["title"] == "Which page mentions Marker007?"
    roles = [m["role"] for m in detail["messages"]]
    assert roles == ["user", "assistant"]
    saved = detail["messages"][1]
    assert saved["id"] == done["message_id"]
    assert saved["content"] == answer.strip()
    assert saved["citations"][0]["marker"] == cited["marker"]
    assert saved["model"] == "fake/chat" and saved["latency_ms"] is not None

    usage = await db.scalar(select(func.count()).select_from(UsageEvent).where(UsageEvent.kind == "chat"))
    assert usage and usage >= 1


async def test_unanswerable_question_says_it_could_not_find_it(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid)
    events = await _ask(client, tokens, wid, conversation["id"], "Zebras quantum xylophone?")
    answer = "".join(d["text"] for n, d in events if n == "token")
    assert "couldn't find this in your sources" in answer
    assert dict(events)["citations"]["citations"] == []


async def test_follow_up_questions_are_condensed_with_history(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid)
    await _ask(client, tokens, wid, conversation["id"], "What does chlorophyll absorb?")
    events = await _ask(client, tokens, wid, conversation["id"], "And where does the Calvin cycle happen?")
    assert dict(events)["retrieval"]["query"] == "And where does the Calvin cycle happen?"
    detail = (
        await client.get(
            f"/workspaces/{wid}/conversations/{conversation['id']}", headers=tokens.headers(ALICE)
        )
    ).json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant", "user", "assistant"]


async def test_source_scope_limits_retrieval(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    scoped = await _new_conversation(client, tokens, wid, source_ids=[ready_workspace["report"]])
    assert scoped["source_ids"] == [ready_workspace["report"]]
    events = await _ask(client, tokens, wid, scoped["id"], "Which page mentions Marker007?")
    candidates = dict(events)["retrieval"]["candidates"]
    assert candidates and {c["source_id"] for c in candidates} == {ready_workspace["report"]}

    # Widen the scope back to all sources.
    updated = await client.patch(
        f"/workspaces/{wid}/conversations/{scoped['id']}",
        json={"source_ids": None},
        headers=tokens.headers(ALICE),
    )
    assert updated.json()["source_ids"] is None


async def test_scope_must_reference_workspace_sources(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    other = await create_workspace(client, tokens, BOB)
    resp = await client.post(
        f"/workspaces/{other}/conversations",
        json={"source_ids": [ready_workspace["pdf"]]},
        headers=tokens.headers(BOB),
    )
    assert resp.status_code == 400 and resp.json()["error"]["code"] == "invalid_scope"


async def test_regenerate_replaces_the_last_answer(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid)
    first = dict(await _ask(client, tokens, wid, conversation["id"], "What does chlorophyll absorb?"))["done"]
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{conversation['id']}/regenerate", headers=tokens.headers(ALICE)
    )
    second = dict(parse_sse(resp.text))["done"]
    assert second["message_id"] != first["message_id"]
    detail = (
        await client.get(
            f"/workspaces/{wid}/conversations/{conversation['id']}", headers=tokens.headers(ALICE)
        )
    ).json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"]
    assert detail["messages"][1]["id"] == second["message_id"]


async def test_regenerate_without_a_question_reports_an_error(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid)
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{conversation['id']}/regenerate", headers=tokens.headers(ALICE)
    )
    events = parse_sse(resp.text)
    assert events == [
        (
            "error",
            {"message": "There's no question to regenerate an answer for.", "code": "nothing_to_regenerate"},
        )
    ]


async def test_feedback_rename_and_delete(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid, title="Plants")
    done = dict(await _ask(client, tokens, wid, conversation["id"], "What does chlorophyll absorb?"))["done"]
    resp = await client.post(
        f"/workspaces/{wid}/messages/{done['message_id']}/feedback",
        json={"feedback": "up"},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 200 and resp.json()["feedback"] == "up"
    resp = await client.post(
        f"/workspaces/{wid}/messages/{done['message_id']}/feedback",
        json={"feedback": None},
        headers=tokens.headers(ALICE),
    )
    assert resp.json()["feedback"] is None

    detail = (
        await client.get(
            f"/workspaces/{wid}/conversations/{conversation['id']}", headers=tokens.headers(ALICE)
        )
    ).json()
    user_message = detail["messages"][0]["id"]
    resp = await client.post(
        f"/workspaces/{wid}/messages/{user_message}/feedback",
        json={"feedback": "up"},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 400

    assert detail["title"] == "Plants"  # an explicit title isn't replaced by the first question
    renamed = await client.patch(
        f"/workspaces/{wid}/conversations/{conversation['id']}",
        json={"title": "Botany"},
        headers=tokens.headers(ALICE),
    )
    assert renamed.json()["title"] == "Botany"

    listed = (await client.get(f"/workspaces/{wid}/conversations", headers=tokens.headers(ALICE))).json()
    assert [c["id"] for c in listed["items"]] == [conversation["id"]]
    deleted = await client.delete(
        f"/workspaces/{wid}/conversations/{conversation['id']}", headers=tokens.headers(ALICE)
    )
    assert deleted.status_code == 204
    listed = (await client.get(f"/workspaces/{wid}/conversations", headers=tokens.headers(ALICE))).json()
    assert listed["items"] == []


async def test_conversations_list_most_recent_first_with_cursor(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    first = await _new_conversation(client, tokens, wid, title="First")
    second = await _new_conversation(client, tokens, wid, title="Second")
    await _ask(client, tokens, wid, first["id"], "What does chlorophyll absorb?")  # first becomes most recent
    page = (
        await client.get(f"/workspaces/{wid}/conversations?limit=1", headers=tokens.headers(ALICE))
    ).json()
    assert [c["id"] for c in page["items"]] == [first["id"]]
    rest = (
        await client.get(
            f"/workspaces/{wid}/conversations?limit=1&cursor={page['next_cursor']}",
            headers=tokens.headers(ALICE),
        )
    ).json()
    assert [c["id"] for c in rest["items"]] == [second["id"]]


async def test_conversations_are_private_to_their_creator(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any], db: AsyncSession
) -> None:
    wid = ready_workspace["wid"]
    await add_member(db, wid, BOB, Role.viewer)
    conversation = await _new_conversation(client, tokens, wid)
    done = dict(await _ask(client, tokens, wid, conversation["id"], "What does chlorophyll absorb?"))["done"]

    assert (await client.get(f"/workspaces/{wid}/conversations", headers=tokens.headers(BOB))).json()[
        "items"
    ] == []
    cid = conversation["id"]
    for method, path, body in [
        ("GET", f"/conversations/{cid}", None),
        ("PATCH", f"/conversations/{cid}", {"title": "mine"}),
        ("DELETE", f"/conversations/{cid}", None),
        ("POST", f"/conversations/{cid}/messages", {"content": "hi"}),
        ("POST", f"/conversations/{cid}/regenerate", None),
        ("POST", f"/messages/{done['message_id']}/feedback", {"feedback": "down"}),
    ]:
        resp = await client.request(
            method, f"/workspaces/{wid}{path}", json=body, headers=tokens.headers(BOB)
        )
        assert resp.status_code == 404, (method, path)

    # Viewers can still chat in their own conversations.
    own = await _new_conversation(client, tokens, wid, user=BOB)
    events = await _ask(client, tokens, wid, own["id"], "What does chlorophyll absorb?", user=BOB)
    assert dict(events)["done"]


async def test_chat_is_isolated_between_workspaces(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid)
    carol_wid = await create_workspace(client, tokens, CAROL)
    for method, path, body in [
        ("GET", f"/workspaces/{wid}/conversations", None),
        ("POST", f"/workspaces/{wid}/conversations", {}),
        ("GET", f"/workspaces/{wid}/conversations/{conversation['id']}", None),
        ("POST", f"/workspaces/{wid}/conversations/{conversation['id']}/messages", {"content": "x"}),
        ("GET", f"/workspaces/{carol_wid}/conversations/{conversation['id']}", None),
        ("POST", f"/workspaces/{carol_wid}/conversations/{conversation['id']}/messages", {"content": "x"}),
    ]:
        resp = await client.request(method, path, json=body, headers=tokens.headers(CAROL))
        assert resp.status_code == 404, (method, path)

    # Carol's own conversation can't retrieve Alice's sources.
    own = await _new_conversation(client, tokens, carol_wid, user=CAROL)
    events = await _ask(client, tokens, carol_wid, own["id"], "Which page mentions Marker007?", user=CAROL)
    assert dict(events)["retrieval"]["candidates"] == []
    answer = "".join(d["text"] for n, d in events if n == "token")
    assert "couldn't find" in answer


@pytest.mark.parametrize("settings_overrides", [{"chat_rate_limit_per_minute": 2}])
async def test_chat_is_rate_limited_per_user(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid)
    for _ in range(2):
        await _ask(client, tokens, wid, conversation["id"], "What does chlorophyll absorb?")
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{conversation['id']}/messages",
        json={"content": "again"},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 429
    assert resp.json()["error"]["code"] == "rate_limited"


async def test_deleted_sources_stop_feeding_answers(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    await client.delete(f"/workspaces/{wid}/sources/{ready_workspace['pdf']}", headers=tokens.headers(ALICE))
    conversation = await _new_conversation(client, tokens, wid)
    events = await _ask(client, tokens, wid, conversation["id"], "Which page mentions Marker007?")
    assert all(c["source_id"] != ready_workspace["pdf"] for c in dict(events)["retrieval"]["candidates"])


async def test_progress_events_suggestions_and_search(
    client: httpx.AsyncClient, tokens: TokenFactory, ready_workspace: dict[str, Any]
) -> None:
    wid = ready_workspace["wid"]
    conversation = await _new_conversation(client, tokens, wid)
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{conversation['id']}/messages",
        json={"content": "Which page mentions Marker007?"},
        headers=tokens.headers(ALICE),
    )
    events = parse_sse(resp.text)
    stages = [data["stage"] for name, data in events if name == "status"]
    assert stages == ["searching", "writing"]
    suggestions = dict(events)["suggestions"]["questions"]
    assert len(suggestions) == 3

    # Suggestions are saved with the answer.
    detail = (
        await client.get(
            f"/workspaces/{wid}/conversations/{conversation['id']}", headers=tokens.headers(ALICE)
        )
    ).json()
    assert detail["messages"][-1]["suggestions"] == suggestions

    # Search matches message text and titles, case-insensitively; % and _ are literal.
    other = await _new_conversation(client, tokens, wid, title="Budget notes")
    h = tokens.headers(ALICE)
    by_text = (
        await client.get(f"/workspaces/{wid}/conversations", params={"q": "marker007"}, headers=h)
    ).json()
    assert [c["id"] for c in by_text["items"]] == [conversation["id"]]
    by_title = (
        await client.get(f"/workspaces/{wid}/conversations", params={"q": "BUDGET"}, headers=h)
    ).json()
    assert [c["id"] for c in by_title["items"]] == [other["id"]]
    literal = (await client.get(f"/workspaces/{wid}/conversations", params={"q": "%"}, headers=h)).json()
    assert literal["items"] == []
