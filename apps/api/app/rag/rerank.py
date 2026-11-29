"""Pluggable reranking. Cohere Rerank (via LiteLLM) when COHERE_API_KEY is set; otherwise
the fused (RRF) order is kept."""

from typing import Protocol

import litellm
import structlog

log = structlog.get_logger(__name__)


class Reranker(Protocol):
    async def rerank(self, query: str, documents: list[str], *, top_n: int) -> list[int]:
        """Indexes into `documents`, best first."""
        ...


class NoopReranker:
    async def rerank(self, query: str, documents: list[str], *, top_n: int) -> list[int]:
        return list(range(min(top_n, len(documents))))


class LiteLLMReranker:
    def __init__(self, model: str, api_key: str) -> None:
        self._model = model
        self._api_key = api_key

    async def rerank(self, query: str, documents: list[str], *, top_n: int) -> list[int]:
        if not documents:
            return []
        try:
            response = await litellm.arerank(
                model=self._model, query=query, documents=documents, top_n=top_n, api_key=self._api_key
            )
        except Exception as exc:
            # Reranking improves order but isn't required; fall back to the fused order.
            log.warning("rerank_failed", model=self._model, error=str(exc))
            return list(range(min(top_n, len(documents))))
        results = response.results or []
        order = [int(r["index"]) for r in results if 0 <= int(r["index"]) < len(documents)]
        return order or list(range(min(top_n, len(documents))))
