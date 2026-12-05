"""Every AI call is traced with its feature, workspace, user, model, tokens, cost and latency."""

import base64
import json
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import tracing
from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.core.tracing import Generation, LangfuseTracer, MemoryTracer, TraceContext, trace_scope
from app.llm.services import AIServices
from app.services.studio import generate_study_set
from tests.conftest import ALICE, FakeStorage, TokenFactory
from tests.test_chat_api import ready_workspace  # noqa: F401  (fixture)
from tests.test_studio import studio_deps


@pytest.fixture
def tracer() -> Iterator[MemoryTracer]:
    memory = MemoryTracer()
    previous = tracing.set_tracer(memory)
    yield memory
    tracing.set_tracer(previous)


async def test_chat_answers_are_traced_with_their_workspace_and_user(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready_workspace: dict[str, Any],  # noqa: F811
    tracer: MemoryTracer,
) -> None:
    wid = ready_workspace["wid"]
    tracer.generations.clear()  # drop the ingestion's embeddings
    conv = (
        await client.post(f"/workspaces/{wid}/conversations", json={}, headers=tokens.headers(ALICE))
    ).json()
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{conv['id']}/messages",
        json={"content": "Which page mentions Marker007?"},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 200

    kinds = [g.kind for g in tracer.generations]
    assert "embedding" in kinds and "chat" in kinds and "rerank" in kinds
    answer = next(g for g in tracer.generations if g.name == "chat.stream")
    assert answer.context.feature == "sendMessage"
    assert answer.context.workspace_id == wid and answer.context.user_id == ALICE.id
    assert answer.model == "fake/chat" and answer.tokens_in > 0 and answer.tokens_out > 0
    assert answer.cost_usd == 0.0 and answer.latency_ms >= 0
    assert "Marker007" in answer.output and answer.input[-1]["role"] == "user"
    # One request is one trace.
    assert len({g.context.trace_id for g in tracer.generations}) == 1


async def test_worker_jobs_are_traced_under_their_feature(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready_workspace: dict[str, Any],  # noqa: F811
    tracer: MemoryTracer,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
) -> None:
    wid = ready_workspace["wid"]
    resp = await client.post(
        f"/workspaces/{wid}/study-sets",
        json={"type": "flashcards", "source_ids": [ready_workspace["pdf"]], "count": 3},
        headers=tokens.headers(ALICE),
    )
    tracer.generations.clear()
    with trace_scope("study_set"):
        await generate_study_set(
            studio_deps(sessionmaker, ai, events, storage), uuid.UUID(resp.json()["id"]), 3
        )
    assert tracer.generations
    ctx = tracer.generations[0].context
    assert ctx.feature == "study_set" and ctx.workspace_id == wid and ctx.user_id == ALICE.id


def test_scopes_nest_and_keep_their_workspace() -> None:
    with trace_scope("outer", workspace_id="w1", user_id="u1") as outer:
        with trace_scope("inner") as inner:
            assert inner.feature == "inner" and inner.workspace_id == "w1" and inner.user_id == "u1"
            assert inner.trace_id != outer.trace_id
        assert tracing.current() == outer
    assert tracing.current().feature == "unknown"


def test_cost_comes_from_litellm_prices() -> None:
    assert tracing.model_cost("fake/chat", 100, 100) == 0.0
    cost = tracing.model_cost("gpt-4o-mini", 1_000_000, 0)
    assert cost is not None and cost > 0
    assert tracing.model_cost("nobody/unknown-model", 10, 10) is None


def test_langfuse_tracer_posts_batches_to_the_ingestion_api() -> None:
    sent: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return httpx.Response(207, json={"successes": [], "errors": []})

    tracer = LangfuseTracer(
        "https://langfuse.test/",
        "pk-lf-1",
        "sk-lf-1",
        transport=httpx.MockTransport(handler),
        start_thread=False,
    )
    start = datetime(2026, 12, 5, 10, 0, tzinfo=UTC)
    tracer.record(
        Generation(
            kind="chat",
            name="chat.stream",
            model="groq/llama-3.3-70b-versatile",
            start=start,
            end=start + timedelta(milliseconds=1234),
            tokens_in=120,
            tokens_out=40,
            cost_usd=0.0001,
            input=[{"role": "user", "content": "x" * 10_000}],
            output="An answer.",
            context=TraceContext(feature="sendMessage", workspace_id="w1", user_id="u1", trace_id="t1"),
        )
    )
    tracer.flush()

    assert len(sent) == 1
    request = sent[0]
    assert str(request.url) == "https://langfuse.test/api/public/ingestion"
    assert request.headers["authorization"] == "Basic " + base64.b64encode(b"pk-lf-1:sk-lf-1").decode()
    batch = json.loads(request.content)["batch"]
    assert [e["type"] for e in batch] == ["trace-create", "generation-create"]
    trace, gen = batch[0]["body"], batch[1]["body"]
    assert trace["id"] == "t1" and trace["name"] == "sendMessage" and trace["userId"] == "u1"
    assert "workspace:w1" in trace["tags"]
    assert gen["traceId"] == "t1" and gen["model"] == "groq/llama-3.3-70b-versatile"
    assert gen["usageDetails"] == {"input": 120, "output": 40}
    assert gen["costDetails"] == {"total": 0.0001}
    assert gen["metadata"]["latency_ms"] == 1234 and gen["metadata"]["workspace_id"] == "w1"
    assert gen["endTime"] == "2026-12-05T10:00:01.234000Z"
    # Long inputs are clipped.
    assert len(gen["input"][0]["content"]) <= tracing.MAX_TEXT + 1
    # Nothing left to send.
    tracer.flush()
    assert len(sent) == 1


def test_langfuse_failures_never_raise() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    tracer = LangfuseTracer(
        "https://langfuse.test", "pk", "sk", transport=httpx.MockTransport(handler), start_thread=False
    )
    tracer.record(
        Generation(kind="chat", name="x", model="m", start=datetime.now(UTC), end=datetime.now(UTC))
    )
    tracer.flush()  # logs and keeps going
