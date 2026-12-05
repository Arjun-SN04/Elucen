"""Wrappers that record every model call with `app.core.tracing`. `build_ai_services` and
`build_media_services` wrap their models in these, so call sites don't trace anything themselves."""

import time
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

from app.core import tracing
from app.llm.client import ChatMessage, ChatModel, StreamResult
from app.llm.tts import TTS
from app.rag.embedding import Embedder, Embeddings
from app.rag.parsing.media import PageReader, Transcriber
from app.rag.rerank import Reranker
from app.rag.types import ParsedDocument
from app.rag.web_search import WebResult, WebSearch


def _start() -> tuple[float, datetime]:
    return time.monotonic(), datetime.now(UTC)


def _messages(messages: list[ChatMessage]) -> list[dict[str, str]]:
    return [m.to_dict() for m in messages]


def _model_name(model: Any) -> str:
    return str(getattr(model, "model", "") or getattr(model, "_model", "") or type(model).__name__)


class TracedChat:
    def __init__(self, inner: ChatModel, role: str) -> None:
        self._inner = inner
        # "chat" (the main model) or "fast" (the small model for helpers).
        self._role = role

    @property
    def models(self) -> list[str]:
        return list(getattr(self._inner, "models", []))

    async def stream(
        self, messages: list[ChatMessage], result: StreamResult, *, max_tokens: int = 1500
    ) -> AsyncIterator[str]:
        started, started_at = _start()
        error: str | None = None
        try:
            async for delta in self._inner.stream(messages, result, max_tokens=max_tokens):
                yield delta
        except BaseException as exc:
            error = f"{type(exc).__name__}: {exc}"
            raise
        finally:
            tracing.record(
                kind="chat",
                name=f"{self._role}.stream",
                model=result.model or _model_name(self._inner),
                started=started,
                started_at=started_at,
                tokens_in=result.tokens_in,
                tokens_out=result.tokens_out,
                input=_messages(messages),
                output=result.text,
                error=error,
            )

    async def complete(self, messages: list[ChatMessage], *, max_tokens: int = 400) -> StreamResult:
        started, started_at = _start()
        try:
            result = await self._inner.complete(messages, max_tokens=max_tokens)
        except Exception as exc:
            tracing.record(
                kind="chat",
                name=f"{self._role}.complete",
                model=_model_name(self._inner),
                started=started,
                started_at=started_at,
                input=_messages(messages),
                error=f"{type(exc).__name__}: {exc}",
            )
            raise
        tracing.record(
            kind="chat",
            name=f"{self._role}.complete",
            model=result.model,
            started=started,
            started_at=started_at,
            tokens_in=result.tokens_in,
            tokens_out=result.tokens_out,
            input=_messages(messages),
            output=result.text,
        )
        return result


class TracedEmbedder:
    def __init__(self, inner: Embedder) -> None:
        self._inner = inner
        self.model = inner.model

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)

    async def embed(self, texts: list[str]) -> Embeddings:
        started, started_at = _start()
        try:
            result = await self._inner.embed(texts)
        except Exception as exc:
            tracing.record(
                kind="embedding",
                name="embed",
                model=self.model,
                started=started,
                started_at=started_at,
                input={"texts": len(texts)},
                error=f"{type(exc).__name__}: {exc}",
            )
            raise
        tracing.record(
            kind="embedding",
            name="embed",
            model=result.model,
            started=started,
            started_at=started_at,
            tokens_in=result.tokens,
            # Vectors would swamp the trace; the first text shows what was embedded.
            input={"texts": len(texts), "first": texts[0] if texts else ""},
            output={"vectors": len(result.vectors)},
        )
        return result


class TracedReranker:
    def __init__(self, inner: Reranker) -> None:
        self._inner = inner

    async def rerank(self, query: str, documents: list[str], *, top_n: int) -> list[int]:
        started, started_at = _start()
        order = await self._inner.rerank(query, documents, top_n=top_n)
        tracing.record(
            kind="rerank",
            name="rerank",
            model=_model_name(self._inner),
            started=started,
            started_at=started_at,
            input={"query": query, "documents": len(documents), "top_n": top_n},
            output=order,
            # Rerank is priced per search, which LiteLLM's token price list doesn't cover.
            cost_usd=None,
        )
        return order


class TracedWebSearch:
    def __init__(self, inner: WebSearch) -> None:
        self._inner = inner

    async def search(self, query: str, *, max_results: int) -> list[WebResult]:
        started, started_at = _start()
        error: str | None = None
        results: list[WebResult] = []
        try:
            results = await self._inner.search(query, max_results=max_results)
            return results
        except Exception as exc:
            error = f"{type(exc).__name__}: {exc}"
            raise
        finally:
            tracing.record(
                kind="web_search",
                name="web_search",
                model=type(self._inner).__name__,
                started=started,
                started_at=started_at,
                input=query,
                output=[r.url for r in results],
                error=error,
                cost_usd=None,
            )


class TracedTTS:
    def __init__(self, inner: TTS) -> None:
        self._inner = inner
        self.name = inner.name
        self.voices = inner.voices
        self.max_parallel = inner.max_parallel

    async def speak(self, text: str, voice: str) -> bytes:
        started, started_at = _start()
        error: str | None = None
        audio = b""
        try:
            audio = await self._inner.speak(text, voice)
            return audio
        except Exception as exc:
            error = f"{type(exc).__name__}: {exc}"
            raise
        finally:
            tracing.record(
                kind="tts",
                name="speak",
                model=f"{self.name}/{voice}",
                started=started,
                started_at=started_at,
                input=text,
                output={"bytes": len(audio), "characters": len(text)},
                error=error,
                cost_usd=None,
            )


class TracedTranscriber:
    def __init__(self, inner: Transcriber) -> None:
        self._inner = inner

    async def transcribe(self, data: bytes, filename: str) -> ParsedDocument:
        started, started_at = _start()
        error: str | None = None
        try:
            return await self._inner.transcribe(data, filename)
        except Exception as exc:
            error = f"{type(exc).__name__}: {exc}"
            raise
        finally:
            tracing.record(
                kind="transcription",
                name="transcribe",
                model=_model_name(self._inner),
                started=started,
                started_at=started_at,
                input={"filename": filename, "bytes": len(data)},
                error=error,
                cost_usd=None,
            )


class TracedPageReader:
    def __init__(self, inner: PageReader) -> None:
        self._inner = inner

    async def read_page(self, png: bytes) -> str:
        started, started_at = _start()
        error: str | None = None
        text = ""
        try:
            text = await self._inner.read_page(png)
            return text
        except Exception as exc:
            error = f"{type(exc).__name__}: {exc}"
            raise
        finally:
            tracing.record(
                kind="ocr",
                name="read_page",
                model=_model_name(self._inner),
                started=started,
                started_at=started_at,
                input={"bytes": len(png)},
                output=text,
                error=error,
                cost_usd=None,
            )
