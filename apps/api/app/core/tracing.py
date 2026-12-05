"""LLM tracing: every chat, embedding, rerank and speech call is recorded with the feature, workspace
and user it served, the model, tokens, cost and latency.

Callers describe what they're doing with `trace_scope(feature, ...)` (or `bind(...)` to add the
workspace or user to the current scope). The API fills it in automatically from the route: see
`require_role`. Models are wrapped once in `build_ai_services`, so no call site records anything.

Traces go to Langfuse (its public ingestion API) when LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are
set. Events are batched and sent by a daemon thread, so it works the same in the API's event loop
and in worker tasks that each run their own loop. Without keys, tracing is off.
"""

import atexit
import contextvars
import threading
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from typing import Any, Protocol

import httpx
import structlog

log = structlog.get_logger(__name__)

# Inputs and outputs are cut to this many characters in traces.
MAX_TEXT = 4000


@dataclass(frozen=True)
class TraceContext:
    feature: str = "unknown"
    workspace_id: str | None = None
    user_id: str | None = None
    trace_id: str = field(default_factory=lambda: uuid.uuid4().hex)


_current: contextvars.ContextVar[TraceContext | None] = contextvars.ContextVar("trace_context", default=None)


def current() -> TraceContext:
    return _current.get() or TraceContext()


@contextmanager
def trace_scope(
    feature: str, *, workspace_id: Any = None, user_id: str | None = None
) -> Iterator[TraceContext]:
    """Group the AI calls made inside into one trace named `feature`."""
    parent = _current.get()
    ctx = TraceContext(
        feature=feature,
        workspace_id=str(workspace_id) if workspace_id else (parent.workspace_id if parent else None),
        user_id=user_id or (parent.user_id if parent else None),
    )
    token = _current.set(ctx)
    try:
        yield ctx
    finally:
        _current.reset(token)


def bind(*, feature: str | None = None, workspace_id: Any = None, user_id: str | None = None) -> None:
    """Add details to the current scope (starting one if there's none). Lasts for the rest of the
    current task or request."""
    ctx = current()
    _current.set(
        replace(
            ctx,
            feature=feature or ctx.feature,
            workspace_id=str(workspace_id) if workspace_id else ctx.workspace_id,
            user_id=user_id or ctx.user_id,
        )
    )


@dataclass(frozen=True)
class Generation:
    """One model call."""

    kind: str  # chat | embedding | rerank | tts
    name: str  # what the call did within the feature, e.g. "chat.stream"
    model: str
    start: datetime
    end: datetime
    tokens_in: int = 0
    tokens_out: int = 0
    cost_usd: float | None = None
    input: Any = None
    output: Any = None
    error: str | None = None
    context: TraceContext = field(default_factory=TraceContext)

    @property
    def latency_ms(self) -> int:
        return int((self.end - self.start).total_seconds() * 1000)


class Tracer(Protocol):
    def record(self, generation: Generation) -> None: ...

    def flush(self) -> None: ...


class NoopTracer:
    def record(self, generation: Generation) -> None:
        pass

    def flush(self) -> None:
        pass


class MemoryTracer:
    """Keeps generations in a list, for tests."""

    def __init__(self) -> None:
        self.generations: list[Generation] = []

    def record(self, generation: Generation) -> None:
        self.generations.append(generation)

    def flush(self) -> None:
        pass


def _iso(value: datetime) -> str:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _clip(value: Any) -> Any:
    if isinstance(value, str):
        return value if len(value) <= MAX_TEXT else value[:MAX_TEXT] + "…"
    if isinstance(value, list):
        return [_clip(v) for v in value[:50]]
    if isinstance(value, dict):
        return {k: _clip(v) for k, v in value.items()}
    return value


def langfuse_events(g: Generation) -> list[dict[str, Any]]:
    """The trace and generation events for Langfuse's ingestion API."""
    ctx = g.context
    metadata = {
        "feature": ctx.feature,
        "workspace_id": ctx.workspace_id,
        "kind": g.kind,
        "latency_ms": g.latency_ms,
    }
    trace: dict[str, Any] = {
        "id": ctx.trace_id,
        "name": ctx.feature,
        "userId": ctx.user_id,
        "sessionId": ctx.workspace_id,
        "tags": [ctx.feature, *([f"workspace:{ctx.workspace_id}"] if ctx.workspace_id else [])],
        "metadata": {"workspace_id": ctx.workspace_id},
        "timestamp": _iso(g.start),
    }
    body: dict[str, Any] = {
        "id": uuid.uuid4().hex,
        "traceId": ctx.trace_id,
        "name": g.name,
        "model": g.model,
        "startTime": _iso(g.start),
        "endTime": _iso(g.end),
        "input": _clip(g.input),
        "output": _clip(g.output),
        "usageDetails": {"input": g.tokens_in, "output": g.tokens_out},
        "metadata": metadata,
    }
    if g.cost_usd is not None:
        body["costDetails"] = {"total": g.cost_usd}
    if g.error:
        body["level"] = "ERROR"
        body["statusMessage"] = g.error[:500]
    now = _iso(datetime.now(UTC))
    return [
        {"id": uuid.uuid4().hex, "timestamp": now, "type": "trace-create", "body": trace},
        {"id": uuid.uuid4().hex, "timestamp": now, "type": "generation-create", "body": body},
    ]


class LangfuseTracer:
    """Batches events and posts them to `{host}/api/public/ingestion` from a daemon thread."""

    def __init__(
        self,
        host: str,
        public_key: str,
        secret_key: str,
        *,
        flush_seconds: float = 2.0,
        max_batch: int = 100,
        transport: httpx.BaseTransport | None = None,
        start_thread: bool = True,
    ) -> None:
        self._url = host.rstrip("/") + "/api/public/ingestion"
        self._auth = (public_key, secret_key)
        self._flush_seconds = flush_seconds
        self._max_batch = max_batch
        self._buffer: list[dict[str, Any]] = []
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._client = httpx.Client(timeout=10, transport=transport)
        if start_thread:
            threading.Thread(target=self._loop, name="langfuse-tracer", daemon=True).start()
            atexit.register(self.flush)

    def record(self, generation: Generation) -> None:
        try:
            events = langfuse_events(generation)
        except Exception:  # tracing must never break a feature
            log.exception("trace_build_failed")
            return
        with self._lock:
            self._buffer.extend(events)
            # Keep memory bounded if Langfuse is down for a long time.
            if len(self._buffer) > self._max_batch * 50:
                del self._buffer[: len(self._buffer) - self._max_batch * 50]
            full = len(self._buffer) >= self._max_batch
        if full:
            self._wake.set()

    def flush(self) -> None:
        while True:
            with self._lock:
                batch, self._buffer = self._buffer[: self._max_batch], self._buffer[self._max_batch :]
            if not batch:
                return
            try:
                resp = self._client.post(self._url, json={"batch": batch}, auth=self._auth)
                if resp.status_code >= 400:
                    log.warning("langfuse_ingest_failed", status=resp.status_code, body=resp.text[:300])
                    return
            except httpx.HTTPError as exc:
                log.warning("langfuse_ingest_failed", error=str(exc))
                return

    def _loop(self) -> None:
        while True:
            self._wake.wait(self._flush_seconds)
            self._wake.clear()
            self.flush()


_tracer: Tracer = NoopTracer()


def get_tracer() -> Tracer:
    return _tracer


def set_tracer(tracer: Tracer) -> Tracer:
    """Replace the process's tracer; returns the previous one."""
    global _tracer
    previous, _tracer = _tracer, tracer
    return previous


def configure(public_key: str, secret_key: str, host: str) -> None:
    """Send traces to Langfuse when both keys are set (once per process)."""
    if public_key and secret_key and isinstance(_tracer, NoopTracer):
        set_tracer(LangfuseTracer(host, public_key, secret_key))
        log.info("langfuse_tracing_on", host=host)


def model_cost(model: str, tokens_in: int, tokens_out: int) -> float | None:
    """The call's cost in USD from LiteLLM's price list, when the model is in it."""
    if not model or model.startswith("fake/"):
        return 0.0 if model.startswith("fake/") else None
    try:
        import litellm

        prompt, completion = litellm.cost_per_token(
            model=model, prompt_tokens=tokens_in, completion_tokens=tokens_out
        )
        return float(prompt + completion)
    except Exception:  # unknown model or price
        return None


def record(
    *,
    kind: str,
    name: str,
    model: str,
    started: float,
    started_at: datetime,
    tokens_in: int = 0,
    tokens_out: int = 0,
    input: Any = None,
    output: Any = None,
    error: str | None = None,
    cost_usd: float | None = None,
) -> None:
    """Record a call that began at `started` (time.monotonic()) / `started_at`."""
    elapsed = time.monotonic() - started
    end = started_at.fromtimestamp(started_at.timestamp() + elapsed, tz=UTC)
    try:
        get_tracer().record(
            Generation(
                kind=kind,
                name=name,
                model=model,
                start=started_at,
                end=end,
                tokens_in=tokens_in,
                tokens_out=tokens_out,
                cost_usd=cost_usd if cost_usd is not None else model_cost(model, tokens_in, tokens_out),
                input=input,
                output=output,
                error=error,
                context=current(),
            )
        )
    except Exception:  # tracing must never break a feature
        log.exception("trace_record_failed")
