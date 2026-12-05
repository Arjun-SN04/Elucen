"""Answer-quality evaluation with Ragas (docs/RAG.md, "Evaluation").

An eval set is a list of test questions, each optionally with a reference answer. A run answers
every question with the live pipeline (the same retrieval and answer prompt as chat, without
history or web search) and scores each answer:

- faithfulness: are the answer's claims supported by the retrieved passages?
- answer_relevancy: does the answer address the question?
- context_precision: are the relevant passages ranked first? (needs a reference)
- context_recall: do the passages cover everything the reference says? (needs a reference)

Ragas runs its judge prompts on our own chat model and embeddings (adapters below), so judging
uses the configured fallback chain and is traced like every other AI call. Runs count against
the workspace's monthly AI tokens.
"""

import json
import re
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from statistics import mean
from typing import Any, Protocol

import structlog
from pydantic import BaseModel, ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import tracing
from app.core.errors import AppError, NotFound
from app.core.events import EventBus
from app.db.base import utcnow
from app.db.models import EvalCase, EvalRun, EvalSet, UsageEvent, UsageKind, Workspace
from app.llm.client import ChatMessage, ChatModel, LLMError
from app.rag.embedding import Embedder
from app.rag.prompting import AnswerStyle, answer_messages, normalize_markers, tidy_dashes
from app.rag.rerank import Reranker
from app.rag.retrieval import RetrievalParams, retrieve
from app.schemas.workspace import AnswerSettings
from app.services.chat import _valid_scope

log = structlog.get_logger(__name__)

METRICS = ("faithfulness", "answer_relevancy", "context_precision", "context_recall")
MAX_CASES = 100
# Passages kept per case in the stored results (the run page shows them).
CONTEXT_CHARS = 1200
ACTIVE = ("queued", "running")


# ---------------------------------------------------------------------------- scoring


@dataclass(frozen=True)
class Sample:
    question: str
    answer: str
    contexts: list[str]
    reference: str | None


class Scorer(Protocol):
    name: str

    @property
    def tokens(self) -> int:
        """Tokens the judge model has used so far."""
        ...

    async def score(self, sample: Sample) -> dict[str, float | None]: ...


_WORD = re.compile(r"[a-z0-9]+")


def _words(text: str) -> set[str]:
    return {w for w in _WORD.findall(text.lower()) if len(w) > 2}


def _overlap(a: str, b: str) -> float:
    wa, wb = _words(a), _words(b)
    return len(wa & wb) / len(wa) if wa else 0.0


class FakeScorer:
    """Word-overlap stand-ins for the Ragas metrics, for tests and LLM_FAKE."""

    name = "fake"
    tokens = 0

    async def score(self, sample: Sample) -> dict[str, float | None]:
        context = " ".join(sample.contexts)
        answer = re.sub(r"\[\d+\]", "", sample.answer)
        scores: dict[str, float | None] = {
            "faithfulness": round(_overlap(answer, context), 4) if sample.contexts else 0.0,
            "answer_relevancy": round(_overlap(sample.question, answer), 4),
            "context_precision": None,
            "context_recall": None,
        }
        if sample.reference:
            ranked = [_overlap(sample.reference, c) > 0.3 for c in sample.contexts]
            hits = [sum(ranked[: i + 1]) / (i + 1) for i, r in enumerate(ranked) if r]
            scores["context_precision"] = round(mean(hits), 4) if hits else 0.0
            scores["context_recall"] = round(_overlap(sample.reference, context), 4)
        return scores


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.MULTILINE)


def _json_object(text: str) -> Any:
    cleaned = _FENCE.sub("", text.strip())
    start, end = cleaned.find("{"), cleaned.rfind("}")
    return json.loads(cleaned[start : end + 1] if start >= 0 and end > start else cleaned)


class _JudgeChat:
    """Structured output over our ChatModel: the response model's JSON schema goes in the prompt
    and the reply is validated, with one retry that shows the model its mistake."""

    def __init__(self, chat: ChatModel) -> None:
        self.chat = chat
        self.tokens = 0

    async def generate[M: BaseModel](self, prompt: str, response_model: type[M]) -> M:
        schema = json.dumps(response_model.model_json_schema())
        messages = [
            ChatMessage(
                "system",
                "You are an evaluation judge. Reply with only one JSON object that matches this JSON "
                f"schema, with no other text:\n{schema}",
            ),
            ChatMessage("user", prompt),
        ]
        error = ""
        for _ in range(2):
            result = await self.chat.complete(messages, max_tokens=3000)
            self.tokens += result.tokens_in + result.tokens_out
            try:
                return response_model.model_validate(_json_object(result.text))
            except (ValidationError, ValueError) as exc:
                error = str(exc)[:500]
                messages = [
                    *messages,
                    ChatMessage("assistant", result.text[:4000]),
                    ChatMessage("user", f"That wasn't valid: {error}\nReply with only the JSON object."),
                ]
        raise ValueError(f"The judge didn't return valid JSON: {error}")


class RagasScorer:
    """The Ragas metrics, judged by our chat model and embeddings."""

    name = "ragas"

    def __init__(self, judge: ChatModel, embedder: Embedder) -> None:
        # Imported here: Ragas (and pandas) load only in the worker, when a run starts.
        from ragas.embeddings.base import BaseRagasEmbedding
        from ragas.llms.base import InstructorBaseRagasLLM
        from ragas.metrics.collections import (
            AnswerRelevancy,
            ContextPrecision,
            ContextRecall,
            Faithfulness,
        )

        self._judge = _JudgeChat(judge)
        judge_chat = self._judge

        class _LLM(InstructorBaseRagasLLM):
            async def agenerate(self, prompt: str, response_model: Any) -> Any:
                return await judge_chat.generate(prompt, response_model)

            def generate(self, prompt: str, response_model: Any) -> Any:
                raise NotImplementedError("Only async generation is used.")

        class _Embeddings(BaseRagasEmbedding):
            async def aembed_text(self, text: str, **kwargs: Any) -> list[float]:
                return (await embedder.embed([text])).vectors[0]

            async def aembed_texts(self, texts: list[str], **kwargs: Any) -> list[list[float]]:
                return (await embedder.embed(texts)).vectors

            def embed_text(self, text: str, **kwargs: Any) -> list[float]:
                raise NotImplementedError("Only async embedding is used.")

        llm, embeddings = _LLM(), _Embeddings()
        self._faithfulness = Faithfulness(llm=llm)
        self._relevancy = AnswerRelevancy(llm=llm, embeddings=embeddings, strictness=2)
        self._precision = ContextPrecision(llm=llm)
        self._recall = ContextRecall(llm=llm)

    @property
    def tokens(self) -> int:
        return self._judge.tokens

    async def _metric(self, name: str, call: Callable[[], Awaitable[Any]]) -> float | None:
        try:
            value = (await call()).value
        except Exception as exc:  # one failed metric shouldn't sink the case
            log.warning("eval_metric_failed", metric=name, error=f"{type(exc).__name__}: {str(exc)[:300]}")
            return None
        return round(float(value), 4) if value is not None and value == value else None  # NaN -> None

    async def score(self, sample: Sample) -> dict[str, float | None]:
        contexts = sample.contexts or ["(no passages were found)"]
        scores: dict[str, float | None] = {
            "faithfulness": await self._metric(
                "faithfulness",
                lambda: self._faithfulness.ascore(
                    user_input=sample.question, response=sample.answer, retrieved_contexts=contexts
                ),
            ),
            "answer_relevancy": await self._metric(
                "answer_relevancy",
                lambda: self._relevancy.ascore(user_input=sample.question, response=sample.answer),
            ),
            "context_precision": None,
            "context_recall": None,
        }
        if sample.reference:
            reference = sample.reference
            scores["context_precision"] = await self._metric(
                "context_precision",
                lambda: self._precision.ascore(
                    user_input=sample.question, reference=reference, retrieved_contexts=contexts
                ),
            )
            scores["context_recall"] = await self._metric(
                "context_recall",
                lambda: self._recall.ascore(
                    user_input=sample.question, reference=reference, retrieved_contexts=contexts
                ),
            )
        return scores


def chat_models(chat: ChatModel) -> list[str]:
    """The chat model's fallback chain (or its single model), to record with a run."""
    models = list(getattr(chat, "models", None) or [])
    return models or [
        str(getattr(chat, "model", None) or getattr(getattr(chat, "_inner", None), "model", "unknown"))
    ]


# ---------------------------------------------------------------------------- sets and cases


async def get_set(session: AsyncSession, workspace_id: uuid.UUID, set_id: uuid.UUID) -> EvalSet:
    found = await session.scalar(
        select(EvalSet).where(EvalSet.id == set_id, EvalSet.workspace_id == workspace_id)
    )
    if found is None:
        raise NotFound("Eval set not found.")
    return found


async def list_sets(
    session: AsyncSession, workspace_id: uuid.UUID
) -> list[tuple[EvalSet, int, EvalRun | None]]:
    """Sets, newest first, with their case count and latest run."""
    sets = list(
        (
            await session.scalars(
                select(EvalSet)
                .where(EvalSet.workspace_id == workspace_id)
                .order_by(EvalSet.created_at.desc())
            )
        ).all()
    )
    if not sets:
        return []
    ids = [s.id for s in sets]
    counts = dict(
        (
            await session.execute(
                select(EvalCase.set_id, func.count())
                .where(EvalCase.set_id.in_(ids))
                .group_by(EvalCase.set_id)
            )
        ).all()
    )
    latest: dict[uuid.UUID, EvalRun] = {}
    for run in (
        await session.scalars(
            select(EvalRun).where(EvalRun.set_id.in_(ids)).order_by(EvalRun.created_at.desc())
        )
    ).all():
        latest.setdefault(run.set_id, run)
    return [(s, int(counts.get(s.id, 0)), latest.get(s.id)) for s in sets]


async def list_cases(session: AsyncSession, set_id: uuid.UUID) -> list[EvalCase]:
    return list(
        (
            await session.scalars(
                select(EvalCase).where(EvalCase.set_id == set_id).order_by(EvalCase.created_at, EvalCase.id)
            )
        ).all()
    )


async def add_cases(
    session: AsyncSession, eval_set: EvalSet, cases: list[tuple[str, str | None, list[uuid.UUID] | None]]
) -> list[EvalCase]:
    existing = await session.scalar(
        select(func.count()).select_from(EvalCase).where(EvalCase.set_id == eval_set.id)
    )
    if (existing or 0) + len(cases) > MAX_CASES:
        raise AppError(f"An eval set can have up to {MAX_CASES} questions.", code="too_many_cases")
    created = []
    for question, reference, source_ids in cases:
        case = EvalCase(
            set_id=eval_set.id,
            workspace_id=eval_set.workspace_id,
            question=question.strip(),
            reference=(reference or "").strip() or None,
            source_ids=await _valid_scope(session, eval_set.workspace_id, source_ids),
        )
        session.add(case)
        created.append(case)
    eval_set.updated_at = utcnow()
    await session.flush()
    return created


async def get_case(session: AsyncSession, workspace_id: uuid.UUID, case_id: uuid.UUID) -> EvalCase:
    case = await session.scalar(
        select(EvalCase).where(EvalCase.id == case_id, EvalCase.workspace_id == workspace_id)
    )
    if case is None:
        raise NotFound("Eval question not found.")
    return case


# ---------------------------------------------------------------------------- runs


async def get_run(session: AsyncSession, workspace_id: uuid.UUID, run_id: uuid.UUID) -> EvalRun:
    run = await session.scalar(
        select(EvalRun).where(EvalRun.id == run_id, EvalRun.workspace_id == workspace_id)
    )
    if run is None:
        raise NotFound("Eval run not found.")
    return run


async def list_runs(session: AsyncSession, set_id: uuid.UUID) -> list[EvalRun]:
    return list(
        (
            await session.scalars(
                select(EvalRun).where(EvalRun.set_id == set_id).order_by(EvalRun.created_at.desc()).limit(50)
            )
        ).all()
    )


async def start_run(
    session: AsyncSession, eval_set: EvalSet, user_id: str, *, label: str, config: dict[str, Any]
) -> EvalRun:
    count = await session.scalar(
        select(func.count()).select_from(EvalCase).where(EvalCase.set_id == eval_set.id)
    )
    if not count:
        raise AppError("Add some questions to this set before running it.", code="no_cases")
    active = await session.scalar(
        select(func.count())
        .select_from(EvalRun)
        .where(EvalRun.set_id == eval_set.id, EvalRun.status.in_(ACTIVE))
    )
    if active:
        raise AppError("This set is already being run.", code="run_active", status_code=409)
    run = EvalRun(
        set_id=eval_set.id,
        workspace_id=eval_set.workspace_id,
        created_by=user_id,
        label=label.strip()[:200],
        case_count=int(count),
        config=config,
    )
    session.add(run)
    await session.flush()
    return run


@dataclass
class EvalDeps:
    sessionmaker: async_sessionmaker[AsyncSession]
    chat: ChatModel
    embedder: Embedder
    reranker: Reranker
    events: EventBus
    scorer: Scorer
    params: RetrievalParams = field(default_factory=RetrievalParams)


async def _publish(deps: EvalDeps, run: EvalRun) -> None:
    await deps.events.publish(
        run.workspace_id,
        {
            "type": "eval",
            "run_id": str(run.id),
            "set_id": str(run.set_id),
            "status": run.status,
            "cases_done": run.cases_done,
        },
    )


def aggregate(results: list[dict[str, Any]]) -> dict[str, float | None]:
    out: dict[str, float | None] = {}
    for metric in METRICS:
        values = [r["scores"][metric] for r in results if (r.get("scores") or {}).get(metric) is not None]
        out[metric] = round(mean(values), 4) if values else None
    return out


async def _answer(
    deps: EvalDeps, run: EvalRun, case: EvalCase, style: AnswerStyle
) -> tuple[str, list[str], int]:
    scope = [uuid.UUID(s) for s in case.source_ids] if case.source_ids is not None else None
    async with deps.sessionmaker() as session, session.begin():
        items, _ = await retrieve(
            session,
            workspace_id=run.workspace_id,
            viewer_id=run.created_by,
            query=case.question,
            embedder=deps.embedder,
            reranker=deps.reranker,
            source_ids=scope,
            params=deps.params,
        )
    result = await deps.chat.complete(answer_messages(case.question, items, [], style=style), max_tokens=1500)
    answer = tidy_dashes(normalize_markers(result.text.strip()))
    return answer, [i.content for i in items], result.tokens_in + result.tokens_out


async def execute_run(deps: EvalDeps, run_id: uuid.UUID) -> None:
    """Answer and score every case of a run. Called by the Celery task."""
    async with deps.sessionmaker() as session:
        run = await session.get(EvalRun, run_id)
        if run is None or run.status != "queued":
            return
        tracing.bind(workspace_id=run.workspace_id, user_id=run.created_by)
        workspace = await session.get(Workspace, run.workspace_id)
        settings = AnswerSettings.of(workspace) if workspace else AnswerSettings()
        cases = await list_cases(session, run.set_id)
        run.status, run.started_at, run.case_count = "running", utcnow(), len(cases)
        await session.commit()
        await session.refresh(run)
        session.expunge_all()
    await _publish(deps, run)
    style = AnswerStyle(length=settings.length, language=settings.language)

    results: list[dict[str, Any]] = []
    answer_tokens = 0
    failure: str | None = None
    for case in cases:
        started = time.monotonic()
        entry: dict[str, Any] = {
            "case_id": str(case.id),
            "question": case.question,
            "reference": case.reference,
            "answer": "",
            "contexts": [],
            "scores": dict.fromkeys(METRICS),
            "latency_ms": None,
            "error": None,
        }
        try:
            answer, contexts, tokens = await _answer(deps, run, case, style)
            answer_tokens += tokens
            entry.update(
                answer=answer,
                contexts=[c[:CONTEXT_CHARS] for c in contexts],
                latency_ms=int((time.monotonic() - started) * 1000),
            )
            entry["scores"] = await deps.scorer.score(
                Sample(question=case.question, answer=answer, contexts=contexts, reference=case.reference)
            )
        except LLMError as exc:
            entry["error"] = str(exc)
        except Exception as exc:
            log.exception("eval_case_failed", run_id=str(run_id), case_id=str(case.id))
            entry["error"] = f"{type(exc).__name__}: {str(exc)[:300]}"
        results.append(entry)
        async with deps.sessionmaker() as session:
            saved = await session.get(EvalRun, run_id)
            if saved is None:
                return  # the set was deleted mid-run
            saved.results, saved.cases_done = list(results), len(results)
            saved.scores = aggregate(results)
            await session.commit()
            run.cases_done = len(results)
        await _publish(deps, run)

    if results and all(r["error"] for r in results):
        failure = results[0]["error"]
    async with deps.sessionmaker() as session:
        saved = await session.get(EvalRun, run_id)
        if saved is None:
            return
        saved.status = "failed" if failure else "done"
        saved.error = failure
        saved.finished_at = utcnow()
        saved.tokens = answer_tokens + deps.scorer.tokens
        if saved.tokens:
            session.add(
                UsageEvent(
                    workspace_id=saved.workspace_id,
                    user_id=saved.created_by,
                    kind=UsageKind.eval,
                    model=str(saved.config.get("model") or ""),
                    tokens_in=saved.tokens,
                    tokens_out=0,
                )
            )
        await session.commit()
        run.status = saved.status
    await _publish(deps, run)
