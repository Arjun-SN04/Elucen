"""The AI components a request or task needs, built once from settings."""

from dataclasses import dataclass

from app.core.config import Settings
from app.llm.client import ChatModel, FakeChat, LiteLLMChat
from app.llm.models import configured_chat_models, provider_keys
from app.rag.embedding import Embedder, FakeEmbedder, LiteLLMEmbedder
from app.rag.rerank import LiteLLMReranker, NoopReranker, Reranker


@dataclass(frozen=True)
class AIServices:
    embedder: Embedder
    chat: ChatModel
    fast: ChatModel
    reranker: Reranker


def build_ai_services(settings: Settings) -> AIServices:
    if settings.llm_fake:
        fake = FakeChat()
        return AIServices(embedder=FakeEmbedder(), chat=fake, fast=fake, reranker=NoopReranker())
    keys = provider_keys(settings)
    reranker: Reranker = (
        LiteLLMReranker(settings.rerank_model, settings.cohere_api_key)
        if settings.cohere_api_key
        else NoopReranker()
    )
    chat_models = configured_chat_models(settings)
    effort = settings.llm_reasoning_effort or None
    fast_effort = settings.fast_reasoning_effort or None
    return AIServices(
        embedder=LiteLLMEmbedder(
            settings.embedding_model, api_keys=keys, batch_size=settings.embedding_batch_size
        ),
        chat=LiteLLMChat(chat_models, api_keys=keys, reasoning_effort=effort),
        # The fast model falls back to the main chain when it fails.
        fast=LiteLLMChat(
            [settings.fast_model, *chat_models], api_keys=keys, temperature=0.0, reasoning_effort=fast_effort
        ),
        reranker=reranker,
    )
