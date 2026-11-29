"""Embeddings via LiteLLM, batched, with retry and exponential backoff.

`FakeEmbedder` is a deterministic stand-in (feature hashing of words) used by tests, CI and
`LLM_FAKE=true`. Texts that share words get similar vectors, so retrieval still behaves.
"""

import asyncio
import hashlib
import math
import random
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Protocol

import litellm
import structlog
from litellm.exceptions import (
    APIConnectionError,
    AuthenticationError,
    InternalServerError,
    RateLimitError,
    ServiceUnavailableError,
    Timeout,
)

from app.db.models import EMBEDDING_DIMENSIONS
from app.llm.models import api_key_for

log = structlog.get_logger(__name__)

_RETRYABLE = (RateLimitError, APIConnectionError, Timeout, InternalServerError, ServiceUnavailableError)


class EmbeddingError(Exception):
    """Embedding failed after retries."""


@dataclass(frozen=True)
class Embeddings:
    vectors: list[list[float]]
    tokens: int
    model: str


class Embedder(Protocol):
    model: str

    async def embed(self, texts: list[str]) -> Embeddings: ...


async def with_backoff[T](
    call: Callable[[], Awaitable[T]], *, attempts: int = 5, base_delay: float = 1.0, what: str = "call"
) -> T:
    for attempt in range(1, attempts + 1):
        try:
            return await call()
        except _RETRYABLE as exc:
            if attempt == attempts:
                raise
            delay = base_delay * 2 ** (attempt - 1) + random.uniform(0, base_delay)  # noqa: S311
            log.warning("retrying", what=what, attempt=attempt, delay=round(delay, 2), error=str(exc))
            await asyncio.sleep(delay)
    raise AssertionError("unreachable")


class LiteLLMEmbedder:
    def __init__(self, model: str, *, api_keys: dict[str, str], batch_size: int = 64) -> None:
        self.model = model
        self._api_key = api_key_for(model, api_keys)
        self._batch_size = batch_size

    async def _batch(self, texts: list[str]) -> tuple[list[list[float]], int]:
        kwargs: dict[str, Any] = {"model": self.model, "input": texts, "dimensions": EMBEDDING_DIMENSIONS}
        if self._api_key:
            kwargs["api_key"] = self._api_key
        response = await with_backoff(lambda: litellm.aembedding(**kwargs), what="embedding")
        vectors = [list(map(float, item["embedding"])) for item in response.data]
        if len(vectors) != len(texts) or any(len(v) != EMBEDDING_DIMENSIONS for v in vectors):
            raise EmbeddingError(
                f"{self.model} returned unexpected embeddings; "
                f"it must produce {EMBEDDING_DIMENSIONS} dimensions."
            )
        usage = getattr(response, "usage", None)
        tokens = int(getattr(usage, "prompt_tokens", 0) or getattr(usage, "total_tokens", 0) or 0)
        return [_normalize(v) for v in vectors], tokens

    async def embed(self, texts: list[str]) -> Embeddings:
        vectors: list[list[float]] = []
        tokens = 0
        for i in range(0, len(texts), self._batch_size):
            try:
                batch_vectors, batch_tokens = await self._batch(texts[i : i + self._batch_size])
            except AuthenticationError as exc:
                raise EmbeddingError(
                    "The embedding provider rejected the API key. Check it in .env."
                ) from exc
            except _RETRYABLE as exc:
                raise EmbeddingError("The embedding provider is unavailable. Try again later.") from exc
            except EmbeddingError:
                raise
            except Exception as exc:
                log.warning("embedding_failed", model=self.model, error=str(exc))
                raise EmbeddingError("The embedding provider returned an error. Try again later.") from exc
            vectors.extend(batch_vectors)
            tokens += batch_tokens
        return Embeddings(vectors=vectors, tokens=tokens, model=self.model)


def _normalize(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vector))
    return [x / norm for x in vector] if norm else vector


_WORD = re.compile(r"[a-z0-9]+")
_STOPWORDS = frozenset(
    [
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "for",
        "from",
        "has",
        "have",
        "in",
        "is",
        "it",
        "its",
        "of",
        "on",
        "or",
        "that",
        "the",
        "this",
        "to",
        "was",
        "were",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "how",
        "with",
        "does",
        "do",
        "did",
        "can",
        "you",
        "your",
        "i",
        "we",
        "our",
    ]
)


def fake_vector(text: str) -> list[float]:
    vector = [0.0] * EMBEDDING_DIMENSIONS
    for word in _WORD.findall(text.lower()):
        if word in _STOPWORDS:
            continue
        stem = word if any(ch.isdigit() for ch in word) else word[:6]
        digest = hashlib.blake2b(stem.encode(), digest_size=8).digest()
        index = int.from_bytes(digest[:4], "little") % EMBEDDING_DIMENSIONS
        vector[index] += 1.0 if digest[4] & 1 else -1.0
    if not any(vector):
        vector[0] = 1.0
    return _normalize(vector)


class FakeEmbedder:
    model = "fake/embedding"

    async def embed(self, texts: list[str]) -> Embeddings:
        return Embeddings(
            vectors=[fake_vector(t) for t in texts],
            tokens=sum(len(t.split()) for t in texts),
            model=self.model,
        )
