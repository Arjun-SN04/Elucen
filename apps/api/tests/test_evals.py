"""Answer-quality evaluation: eval sets, runs scored with Ragas (or the fake scorer), comparisons."""

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import Role, UsageEvent, UsageKind
from app.llm.client import ChatMessage, StreamResult
from app.llm.services import AIServices
from app.services.evals import EvalDeps, FakeScorer, RagasScorer, Sample, _JudgeChat, execute_run
from tests.conftest import ALICE, BOB, TokenFactory, add_member, create_workspace
from tests.test_chat_api import ready_workspace  # noqa: F401  (fixture)


def eval_deps(
    sessionmaker: async_sessionmaker[AsyncSession], ai: AIServices, events: MemoryEventBus
) -> EvalDeps:
    return EvalDeps(
        sessionmaker=sessionmaker,
        chat=ai.chat,
        embedder=ai.embedder,
        reranker=ai.reranker,
        events=events,
        scorer=FakeScorer(),
    )


async def make_set(client: httpx.AsyncClient, tokens: TokenFactory, wid: str, **body: Any) -> dict[str, Any]:
    resp = await client.post(
        f"/workspaces/{wid}/eval-sets", json={"name": "Field guide", **body}, headers=tokens.headers(ALICE)
    )
    assert resp.status_code == 201, resp.text
    data: dict[str, Any] = resp.json()
    return data


async def test_eval_sets_and_cases_are_admin_only(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)
    created = await make_set(client, tokens, wid, description="Smoke test")
    assert created["case_count"] == 0 and created["cases"] == [] and created["latest_run"] is None
    sid = created["id"]

    resp = await client.post(
        f"/workspaces/{wid}/eval-sets/{sid}/cases",
        json={
            "cases": [
                {"question": "Which page mentions Marker007?", "reference": "Page 7 mentions Marker007."},
                {"question": "What is this guide about?"},
            ]
        },
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201 and len(resp.json()) == 2
    case_id = resp.json()[1]["id"]
    edited = await client.patch(
        f"/workspaces/{wid}/eval-cases/{case_id}",
        json={"reference": "A field guide."},
        headers=tokens.headers(ALICE),
    )
    assert edited.json()["reference"] == "A field guide."

    bad = await client.post(
        f"/workspaces/{wid}/eval-sets/{sid}/cases",
        json={"cases": [{"question": "x", "source_ids": [str(uuid.uuid4())]}]},
        headers=tokens.headers(ALICE),
    )
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "invalid_scope"

    listed = (await client.get(f"/workspaces/{wid}/eval-sets", headers=tokens.headers(ALICE))).json()
    assert [(s["name"], s["case_count"]) for s in listed] == [("Field guide", 2)]
    assert (await client.get(f"/workspaces/{wid}/eval-sets", headers=tokens.headers(BOB))).status_code == 403
    resp = await client.post(f"/workspaces/{wid}/eval-sets/{sid}/runs", headers=tokens.headers(BOB))
    assert resp.status_code == 403

    resp = await client.delete(f"/workspaces/{wid}/eval-cases/{case_id}", headers=tokens.headers(ALICE))
    assert resp.status_code == 204
    resp = await client.delete(f"/workspaces/{wid}/eval-sets/{sid}", headers=tokens.headers(ALICE))
    assert resp.status_code == 204
    resp = await client.get(f"/workspaces/{wid}/eval-sets/{sid}", headers=tokens.headers(ALICE))
    assert resp.status_code == 404


async def test_a_run_answers_and_scores_every_case(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready_workspace: dict[str, Any],  # noqa: F811
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    db: AsyncSession,
) -> None:
    wid = ready_workspace["wid"]
    headers = tokens.headers(ALICE)
    sid = (await make_set(client, tokens, wid))["id"]

    empty = await client.post(f"/workspaces/{wid}/eval-sets/{sid}/runs", headers=headers)
    assert empty.status_code == 400 and empty.json()["error"]["code"] == "no_cases"

    await client.post(
        f"/workspaces/{wid}/eval-sets/{sid}/cases",
        json={
            "cases": [
                {
                    "question": "Which page mentions Marker007?",
                    "reference": "Marker007 is mentioned on page 7 of the field guide.",
                },
                {"question": "Which page mentions Marker003?", "source_ids": [ready_workspace["pdf"]]},
                {"question": "What is the capital of Atlantis?"},
            ]
        },
        headers=headers,
    )
    started = await client.post(
        f"/workspaces/{wid}/eval-sets/{sid}/runs", json={"label": "baseline"}, headers=headers
    )
    assert started.status_code == 201, started.text
    run = started.json()
    assert run["status"] == "queued" and run["case_count"] == 3 and run["label"] == "baseline"
    assert run["config"]["model"] == "fake/chat" and run["config"]["scorer"] == "fake"
    assert jobs.evals == [uuid.UUID(run["id"])]
    # One run at a time per set.
    again = await client.post(f"/workspaces/{wid}/eval-sets/{sid}/runs", headers=headers)
    assert again.status_code == 409

    await execute_run(eval_deps(sessionmaker, ai, events), uuid.UUID(run["id"]))

    done = (await client.get(f"/workspaces/{wid}/eval-runs/{run['id']}", headers=headers)).json()
    assert done["status"] == "done" and done["cases_done"] == 3 and done["error"] is None
    first, second, third = done["results"]
    assert "Marker007" in first["answer"] and first["contexts"] and first["latency_ms"] is not None
    assert first["scores"]["faithfulness"] > 0.5 and first["scores"]["context_recall"] is not None
    # Without a reference, only faithfulness and relevancy are scored.
    assert second["scores"]["context_precision"] is None and second["scores"]["faithfulness"] is not None
    assert "couldn't find" in third["answer"]
    for metric in ("faithfulness", "answer_relevancy", "context_precision", "context_recall"):
        assert done["scores"][metric] is not None
    assert done["tokens"] > 0

    statuses = [e["status"] for _, e in events.published if e.get("type") == "eval"]
    assert statuses[0] == "running" and statuses[-1] == "done"
    usage = (await db.scalars(select(UsageEvent).where(UsageEvent.kind == UsageKind.eval))).all()
    assert len(usage) == 1 and usage[0].tokens_in == done["tokens"]

    # A second run, to compare with the first.
    second_run = (await client.post(f"/workspaces/{wid}/eval-sets/{sid}/runs", headers=headers)).json()
    await execute_run(eval_deps(sessionmaker, ai, events), uuid.UUID(second_run["id"]))
    runs = (await client.get(f"/workspaces/{wid}/eval-sets/{sid}/runs", headers=headers)).json()
    assert [r["id"] for r in runs] == [second_run["id"], run["id"]]
    assert runs[0]["scores"] == runs[1]["scores"]  # the fake pipeline is deterministic
    detail = (await client.get(f"/workspaces/{wid}/eval-sets/{sid}", headers=headers)).json()
    assert detail["latest_run"]["id"] == second_run["id"]


class ScriptedJudge:
    """Answers each judge prompt with a valid instance of the JSON schema it was given."""

    model = "fake/judge"

    def __init__(self, first_reply: str | None = None) -> None:
        self.prompts: list[str] = []
        self._first = first_reply

    @staticmethod
    def instance(schema: dict[str, Any], defs: dict[str, Any]) -> Any:
        if "$ref" in schema:
            return ScriptedJudge.instance(defs[schema["$ref"].split("/")[-1]], defs)
        if "anyOf" in schema:
            return ScriptedJudge.instance(schema["anyOf"][0], defs)
        if "enum" in schema:
            return schema["enum"][0]
        kind = schema.get("type")
        if kind == "object":
            return {k: ScriptedJudge.instance(v, defs) for k, v in schema.get("properties", {}).items()}
        if kind == "array":
            return [ScriptedJudge.instance(schema.get("items", {}), defs)]
        return {"integer": 1, "number": 1.0, "boolean": True, "null": None}.get(
            str(kind), "Plants absorb light."
        )

    async def complete(self, messages: list[ChatMessage], *, max_tokens: int = 400) -> StreamResult:
        self.prompts.append(messages[-1].content)
        if self._first is not None:
            reply, self._first = self._first, None
        else:
            schema = json.loads(messages[0].content.split("\n", 1)[1])
            reply = "```json\n" + json.dumps(self.instance(schema, schema.get("$defs", {}))) + "\n```"
        return StreamResult(model=self.model, tokens_in=10, tokens_out=5, text_parts=[reply])

    def stream(
        self, messages: list[ChatMessage], result: StreamResult, *, max_tokens: int = 1500
    ) -> AsyncIterator[str]:
        raise NotImplementedError


async def test_ragas_metrics_run_on_our_models(ai: AIServices) -> None:
    judge = ScriptedJudge()
    scorer = RagasScorer(judge, ai.embedder)
    scores = await scorer.score(
        Sample(
            question="What do plants absorb?",
            answer="Plants absorb red and blue light [1].",
            contexts=["Chlorophyll absorbs mostly red and blue light."],
            reference="Plants absorb red and blue light.",
        )
    )
    assert set(scores) == {"faithfulness", "answer_relevancy", "context_precision", "context_recall"}
    assert all(v is not None and 0.0 <= v <= 1.0 for v in scores.values()), scores
    assert judge.prompts and scorer.tokens == 15 * len(judge.prompts)


class Verdict(BaseModel):
    verdict: int
    reason: str


async def test_judge_retries_once_on_invalid_json() -> None:
    judge = ScriptedJudge(first_reply="Sure! Here it is: not json")
    result = await _JudgeChat(judge).generate("Is it supported?", Verdict)
    assert result == Verdict(verdict=1, reason="Plants absorb light.")
    assert len(judge.prompts) == 2 and "wasn't valid" in judge.prompts[1]
