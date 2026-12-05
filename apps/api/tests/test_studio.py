"""Phase 5: the research agent, audio overviews, and flashcards and quizzes."""

import itertools
import json
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import AgentRun, Role, UsageEvent, UsageKind
from app.llm.services import AIServices
from app.llm.tts import FakeTTS
from app.services.markdown_doc import markdown_to_doc
from app.services.research import ResearchDeps, ResearchLimits, execute, report_markdown
from app.services.studio import StudioDeps, generate_study_set, produce_audio
from tests.conftest import ALICE, BOB, CAROL, FakeStorage, TokenFactory, add_member, create_workspace
from tests.helpers import make_pdf
from tests.test_sources_api import process, upload


@pytest.fixture
async def ready(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> dict[str, Any]:
    wid = await create_workspace(client, tokens, ALICE)
    pdf = await upload(client, tokens, storage, wid, make_pdf(pages=6), filename="field-guide.pdf")
    await process(sessionmaker, storage, ai, events, jobs)
    return {"wid": wid, "pdf": pdf["id"]}


async def fake_fetch(url: str) -> tuple[str, str]:
    return "Fetched page", "The full page text. Webfull008 is only in the fetched page. " * 3


def research_deps(
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
    **limits: Any,
) -> ResearchDeps:
    return ResearchDeps(
        sessionmaker=sessionmaker,
        chat=ai.chat,
        fast=ai.fast,
        embedder=ai.embedder,
        reranker=ai.reranker,
        events=events,
        jobs=jobs,
        web=ai.web,
        fetch=fake_fetch,
        limits=ResearchLimits(**limits),
    )


def studio_deps(
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    storage: FakeStorage,
) -> StudioDeps:
    return StudioDeps(
        sessionmaker=sessionmaker, chat=ai.chat, events=events, storage=storage, tts=FakeTTS(), concurrency=1
    )


def texts(node: dict[str, Any]) -> str:
    if node.get("type") == "text":
        return str(node["text"])
    return " ".join(texts(c) for c in node.get("content", []))


def links(node: dict[str, Any]) -> list[str]:
    found = [m["attrs"]["href"] for m in node.get("marks", []) if m["type"] == "link"]
    for c in node.get("content", []):
        found.extend(links(c))
    return found


# ---------------------------------------------------------------------------- markdown


def test_markdown_to_doc() -> None:
    doc = markdown_to_doc(
        "# Title\n\nSome **bold** and *italic* with `code` [1].\n\n"
        "- one\n- two\n  continued\n\n3. three\n4. four\n\n> quoted\n\n---\n\n"
        "[ok](https://example.com) [app](/w/x/sources/y) [bad](javascript:alert(1))\n\n```\nx = 1\n```"
    )
    types = [b["type"] for b in doc["content"]]
    assert types == [
        "heading",
        "paragraph",
        "bulletList",
        "orderedList",
        "blockquote",
        "horizontalRule",
        "paragraph",
        "codeBlock",
    ]
    para = doc["content"][1]["content"]
    assert {"type": "bold"} in para[1]["marks"] and {"type": "italic"} in para[3]["marks"]
    assert doc["content"][2]["content"][1]["content"][0]["content"][0]["text"] == "two continued"
    assert doc["content"][3]["attrs"] == {"start": 3}
    assert links(doc) == ["https://example.com", "/w/x/sources/y"]
    assert "bad" in texts(doc["content"][6])


def test_report_markdown_renumbers_citations() -> None:
    wid = uuid.uuid4()
    citations = [
        {"marker": 7, "source_title": "Web [page]", "url": "https://a.example/x", "locator": {}},
        {"marker": 2, "source_title": "Guide", "source_id": "s1", "locator": {"page": 3}},
    ]
    out = report_markdown("First [7]. Second [2, 7]. Unknown [9].", citations, wid)
    assert out.startswith("First [1]. Second [1, 2]. Unknown .")
    assert "1. [Web (page)](https://a.example/x) (a.example)" in out
    assert f"2. [Guide](/w/{wid}/sources/s1) (p. 3)" in out


# ---------------------------------------------------------------------------- research agent


async def test_research_run_writes_a_cited_page_and_a_step_timeline(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready: dict[str, Any],
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
    db: AsyncSession,
) -> None:
    wid = ready["wid"]
    resp = await client.post(
        f"/workspaces/{wid}/research",
        json={"goal": "What does the field guide say about Marker003?"},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201, resp.text
    run_id = resp.json()["id"]
    assert resp.json()["status"] == "queued" and jobs.research == [uuid.UUID(run_id)]

    async with events.subscribe(uuid.UUID(wid)) as sub:
        await execute(research_deps(sessionmaker, ai, events, jobs), uuid.UUID(run_id))
        seen = []
        while (event := await sub.next(0.01)) is not None:
            seen.append(event)
    agent_events = [e for e in seen if e["type"] == "agent"]
    assert agent_events[0]["status"] == "running" and agent_events[-1]["status"] == "done"
    assert any(e.get("step") for e in agent_events)

    detail = (await client.get(f"/workspaces/{wid}/research/{run_id}", headers=tokens.headers(ALICE))).json()
    run, steps = detail["run"], detail["steps"]
    assert run["status"] == "done" and run["tokens"] > 0 and run["result_page_id"]
    assert [s["ordinal"] for s in steps] == list(range(1, len(steps) + 1))
    nodes = [s["payload"]["node"] for s in steps]
    for node in ("plan", "search_sources", "web_search", "read", "draft", "critique", "finalize"):
        assert node in nodes, node
    assert steps[0]["type"] == "plan" and steps[-1]["type"] == "final"
    assert {s["type"] for s in steps} == {"plan", "tool_call", "observation", "draft", "final"}
    tools = [s["payload"]["tool"] for s in steps if s["type"] == "tool_call"]
    assert {"search_sources", "web_search", "fetch_url"} <= set(tools)
    search = next(s for s in steps if s["type"] == "observation" and s["payload"]["node"] == "search_sources")
    assert search["payload"]["results"][0]["source_id"] == ready["pdf"]

    page = (
        await client.get(f"/workspaces/{wid}/pages/{run['result_page_id']}", headers=tokens.headers(ALICE))
    ).json()
    assert page["title"].startswith("Report:") and page["icon"] == "telescope"
    body = texts(page["doc"])
    assert "Sources" in body and "[1]" in body
    hrefs = links(page["doc"])
    assert f"/w/{wid}/sources/{ready['pdf']}" in hrefs
    assert "https://example.com/web-result" in hrefs
    # The report is indexed so chat can cite it later.
    assert jobs.ingest

    usage = (await db.scalars(select(UsageEvent).where(UsageEvent.kind == UsageKind.agent))).all()
    assert len(usage) == 1 and usage[0].tokens_in > 0

    listed = (await client.get(f"/workspaces/{wid}/research", headers=tokens.headers(ALICE))).json()
    assert [r["id"] for r in listed] == [run_id]


async def test_research_without_web_only_searches_sources(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready: dict[str, Any],
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
) -> None:
    wid = ready["wid"]
    resp = await client.post(
        f"/workspaces/{wid}/research",
        json={"goal": "Summarize the field guide", "use_web": False},
        headers=tokens.headers(ALICE),
    )
    run_id = resp.json()["id"]
    await execute(research_deps(sessionmaker, ai, events, jobs), uuid.UUID(run_id))
    detail = (await client.get(f"/workspaces/{wid}/research/{run_id}", headers=tokens.headers(ALICE))).json()
    assert detail["run"]["status"] == "done"
    assert "web_search" not in [s["payload"]["node"] for s in detail["steps"]]


async def test_research_limits(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready: dict[str, Any],
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
) -> None:
    wid = ready["wid"]

    async def start() -> str:
        resp = await client.post(
            f"/workspaces/{wid}/research",
            json={"goal": "Field guide overview"},
            headers=tokens.headers(ALICE),
        )
        return str(resp.json()["id"])

    # A small step cap: research stops early but a report is still written.
    short = await start()
    await execute(research_deps(sessionmaker, ai, events, jobs, max_steps=10), uuid.UUID(short))
    detail = (await client.get(f"/workspaces/{wid}/research/{short}", headers=tokens.headers(ALICE))).json()
    assert detail["run"]["status"] == "done" and len(detail["steps"]) <= 10
    assert sum(1 for s in detail["steps"] if s["type"] == "tool_call") == 1

    # A tiny token budget: same, no second search.
    lean = await start()
    await execute(research_deps(sessionmaker, ai, events, jobs, token_budget=10), uuid.UUID(lean))
    detail = (await client.get(f"/workspaces/{wid}/research/{lean}", headers=tokens.headers(ALICE))).json()
    assert detail["run"]["status"] == "done"
    assert sum(1 for s in detail["steps"] if s["type"] == "tool_call") <= 1

    # A cap too small to finish: the run fails with a clear message.
    stuck = await start()
    await execute(research_deps(sessionmaker, ai, events, jobs, max_steps=2), uuid.UUID(stuck))
    detail = (await client.get(f"/workspaces/{wid}/research/{stuck}", headers=tokens.headers(ALICE))).json()
    assert detail["run"]["status"] == "failed" and "limit" in detail["run"]["error"]


async def test_research_cancel_delete_and_concurrency_cap(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready: dict[str, Any],
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
    db: AsyncSession,
) -> None:
    wid = ready["wid"]
    headers = tokens.headers(ALICE)
    ids = []
    for _ in range(2):
        resp = await client.post(f"/workspaces/{wid}/research", json={"goal": "Field guide"}, headers=headers)
        ids.append(resp.json()["id"])
    third = await client.post(f"/workspaces/{wid}/research", json={"goal": "Field guide"}, headers=headers)
    assert third.status_code == 409 and third.json()["error"]["code"] == "too_many_runs"

    assert (await client.delete(f"/workspaces/{wid}/research/{ids[0]}", headers=headers)).status_code == 409
    cancelled = await client.post(f"/workspaces/{wid}/research/{ids[0]}/cancel", headers=headers)
    assert cancelled.json()["status"] == "cancelled"
    # The worker skips a cancelled run.
    await execute(research_deps(sessionmaker, ai, events, jobs), uuid.UUID(ids[0]))
    run = await db.get(AgentRun, uuid.UUID(ids[0]))
    assert run is not None
    await db.refresh(run)
    assert run.status == "cancelled" and run.result_page_id is None
    again = await client.post(f"/workspaces/{wid}/research/{ids[0]}/cancel", headers=headers)
    assert again.status_code == 409
    assert (await client.delete(f"/workspaces/{wid}/research/{ids[0]}", headers=headers)).status_code == 204


async def test_research_permissions_and_isolation(
    client: httpx.AsyncClient, tokens: TokenFactory, ready: dict[str, Any], db: AsyncSession
) -> None:
    wid = ready["wid"]
    await add_member(db, wid, BOB, Role.viewer)
    resp = await client.post(
        f"/workspaces/{wid}/research", json={"goal": "Field guide"}, headers=tokens.headers(BOB)
    )
    assert resp.status_code == 403
    run = await client.post(
        f"/workspaces/{wid}/research", json={"goal": "Field guide"}, headers=tokens.headers(ALICE)
    )
    run_id = run.json()["id"]
    assert (
        await client.get(f"/workspaces/{wid}/research/{run_id}", headers=tokens.headers(BOB))
    ).status_code == 200

    other = await create_workspace(client, tokens, CAROL)
    resp = await client.get(f"/workspaces/{other}/research/{run_id}", headers=tokens.headers(CAROL))
    assert resp.status_code == 404


# ---------------------------------------------------------------------------- audio overviews


async def test_audio_overview_makes_an_mp3_with_a_timed_script(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready: dict[str, Any],
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
    storage: FakeStorage,
    db: AsyncSession,
) -> None:
    wid = ready["wid"]
    resp = await client.post(
        f"/workspaces/{wid}/audio-overviews",
        json={"source_ids": [ready["pdf"]], "focus": "the markers"},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201, resp.text
    oid = resp.json()["id"]
    assert jobs.audio == [uuid.UUID(oid)]

    await produce_audio(studio_deps(sessionmaker, ai, events, storage), uuid.UUID(oid))
    detail = (
        await client.get(f"/workspaces/{wid}/audio-overviews/{oid}", headers=tokens.headers(ALICE))
    ).json()
    assert detail["status"] == "done", detail["error"]
    assert detail["audio_url"] and detail["title"]
    key = f"audio/{wid}/{oid}.mp3"
    mp3 = storage.objects[key]
    assert mp3[:3] == b"ID3" or mp3[0] == 0xFF
    script = detail["script"]
    assert {line["speaker"] for line in script} == {"A", "B"}
    for a, b in itertools.pairwise(script):
        assert a["start_ms"] < a["end_ms"] < b["start_ms"]
    assert detail["duration_ms"] == script[-1]["end_ms"] > 1000
    tts = (await db.scalars(select(UsageEvent).where(UsageEvent.kind == UsageKind.tts))).all()
    assert len(tts) == 1 and tts[0].tokens_in > 0

    assert (
        await client.delete(f"/workspaces/{wid}/audio-overviews/{oid}", headers=tokens.headers(ALICE))
    ).status_code == 204
    assert key in storage.deleted


async def test_audio_overview_fails_clearly_without_tts(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready: dict[str, Any],
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    storage: FakeStorage,
) -> None:
    wid = ready["wid"]
    resp = await client.post(
        f"/workspaces/{wid}/audio-overviews",
        json={"source_ids": [ready["pdf"]]},
        headers=tokens.headers(ALICE),
    )
    oid = resp.json()["id"]
    deps = studio_deps(sessionmaker, ai, events, storage)
    deps.tts = None
    await produce_audio(deps, uuid.UUID(oid))
    detail = (
        await client.get(f"/workspaces/{wid}/audio-overviews/{oid}", headers=tokens.headers(ALICE))
    ).json()
    assert detail["status"] == "failed" and "speech" in detail["error"]
    assert detail["audio_url"] is None


async def test_sources_are_checked(
    client: httpx.AsyncClient, tokens: TokenFactory, ready: dict[str, Any]
) -> None:
    wid = ready["wid"]
    for body, code in (
        ({"source_ids": [str(uuid.uuid4())]}, "invalid_scope"),
        ({"source_ids": []}, "validation_error"),
    ):
        resp = await client.post(
            f"/workspaces/{wid}/audio-overviews", json=body, headers=tokens.headers(ALICE)
        )
        assert resp.status_code in (400, 422) and resp.json()["error"]["code"] == code, resp.text
    other = await create_workspace(client, tokens, CAROL)
    resp = await client.post(
        f"/workspaces/{other}/study-sets",
        json={"type": "quiz", "source_ids": [ready["pdf"]]},
        headers=tokens.headers(CAROL),
    )
    assert resp.status_code == 400 and resp.json()["error"]["code"] == "invalid_scope"


# ---------------------------------------------------------------------------- study sets


@pytest.mark.parametrize("kind", ["flashcards", "quiz"])
async def test_study_sets_cite_their_sources_and_track_practice(
    kind: str,
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready: dict[str, Any],
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
    storage: FakeStorage,
    db: AsyncSession,
) -> None:
    wid = ready["wid"]
    resp = await client.post(
        f"/workspaces/{wid}/study-sets",
        json={"type": kind, "source_ids": [ready["pdf"]], "count": 5},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201, resp.text
    sid = resp.json()["id"]
    assert jobs.study == [(uuid.UUID(sid), 5)]
    await generate_study_set(studio_deps(sessionmaker, ai, events, storage), uuid.UUID(sid), 5)

    detail = (await client.get(f"/workspaces/{wid}/study-sets/{sid}", headers=tokens.headers(ALICE))).json()
    assert detail["status"] == "done", detail["error"]
    assert 1 <= detail["item_count"] == len(detail["items"]) <= 5
    for item in detail["items"]:
        assert item["citation"]["source_id"] == ready["pdf"]
        assert item["citation"]["chunk_id"] and item["citation"]["quote"]
        if kind == "flashcards":
            assert item["front"] and item["back"]
        else:
            assert len(item["options"]) == 4 and 0 <= item["answer"] < 4

    n = detail["item_count"]
    for score in (1, n):
        resp = await client.post(
            f"/workspaces/{wid}/study-sets/{sid}/practice",
            json={"score": score},
            headers=tokens.headers(ALICE),
        )
        assert resp.status_code == 200
    assert resp.json()["progress"] == {"best": n, "last": n, "attempts": 2}
    too_high = await client.post(
        f"/workspaces/{wid}/study-sets/{sid}/practice", json={"score": n + 1}, headers=tokens.headers(ALICE)
    )
    assert too_high.status_code == 400

    # Practice results are per person; viewers can practise but not make or delete sets.
    await add_member(db, wid, BOB, Role.viewer)
    mine = await client.post(
        f"/workspaces/{wid}/study-sets/{sid}/practice", json={"score": 0}, headers=tokens.headers(BOB)
    )
    assert mine.json()["progress"] == {"best": 0, "last": 0, "attempts": 1}
    assert (
        await client.delete(f"/workspaces/{wid}/study-sets/{sid}", headers=tokens.headers(BOB))
    ).status_code == 403
    listed = (await client.get(f"/workspaces/{wid}/study-sets", headers=tokens.headers(ALICE))).json()
    assert listed[0]["progress"]["best"] == n
    assert (
        await client.delete(f"/workspaces/{wid}/study-sets/{sid}", headers=tokens.headers(ALICE))
    ).status_code == 204


def test_fake_quiz_is_valid_json() -> None:
    from app.llm.fake_studio import fake_studio

    out = fake_studio(
        "You write a multiple-choice quiz. Write 2 questions",
        '<source id="1" title="t" location="">\nA sentence long enough to count here.\n</source>',
    )
    assert out is not None and json.loads(out)["items"][0]["source"] == 1


class RevisingChat:
    """FakeChat, except the first review asks for a revision with one more search."""

    def __init__(self, inner: Any) -> None:
        self.inner = inner
        self.reviews = 0

    def stream(self, messages: Any, result: Any, *, max_tokens: int = 1500) -> Any:
        return self.inner.stream(messages, result, max_tokens=max_tokens)

    async def complete(self, messages: Any, *, max_tokens: int = 400) -> Any:
        result = await self.inner.complete(messages, max_tokens=max_tokens)
        if "You review a draft research report" in messages[0].content:
            self.reviews += 1
            if self.reviews == 1:
                result.text_parts = [
                    json.dumps(
                        {
                            "verdict": "revise",
                            "issues": ["Say more about Marker005."],
                            "queries": [{"query": "Marker005", "tool": "sources"}],
                        }
                    )
                ]
        return result


async def test_research_revises_after_critique(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready: dict[str, Any],
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
) -> None:
    wid = ready["wid"]
    resp = await client.post(
        f"/workspaces/{wid}/research",
        json={"goal": "Field guide markers", "use_web": False},
        headers=tokens.headers(ALICE),
    )
    run_id = resp.json()["id"]
    deps = research_deps(sessionmaker, ai, events, jobs)
    chat = RevisingChat(ai.fast)
    deps.fast = chat
    await execute(deps, uuid.UUID(run_id))
    detail = (await client.get(f"/workspaces/{wid}/research/{run_id}", headers=tokens.headers(ALICE))).json()
    assert detail["run"]["status"] == "done"
    nodes = [s["payload"]["node"] for s in detail["steps"]]
    # One critique asks for a revision; after one revision (max_revisions=1) there's no second review.
    assert chat.reviews == 1 and nodes.count("critique") == 1 and nodes.count("draft") == 2
    critique = next(s for s in detail["steps"] if s["payload"]["node"] == "critique")
    assert critique["payload"]["verdict"] == "revise"
    queries = [s["payload"]["input"]["query"] for s in detail["steps"] if s["type"] == "tool_call"]
    assert queries[-1] == "Marker005"
    second = [s for s in detail["steps"] if s["type"] == "draft"][-1]
    assert second["payload"]["revision"] == 1
