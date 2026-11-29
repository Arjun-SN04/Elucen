"""Model registry: which API key goes with which LiteLLM model, and the chat fallback chain.

Model names are configuration (CHAT_MODEL_PRIMARY, CHAT_MODEL_FALLBACKS, FAST_MODEL,
EMBEDDING_MODEL); nothing here hardcodes a model.
"""

from app.core.config import Settings


def provider_keys(settings: Settings) -> dict[str, str]:
    keys = {
        "gemini": settings.gemini_api_key,
        "openai": settings.openai_api_key,
        "groq": settings.groq_api_key,
        "anthropic": settings.anthropic_api_key,
        "cohere": settings.cohere_api_key,
    }
    return {name: key for name, key in keys.items() if key}


def provider_of(model: str) -> str:
    """LiteLLM's provider prefix ("groq/llama-3.1-8b-instant" -> "groq"); bare names are OpenAI's."""
    return model.split("/", 1)[0] if "/" in model else "openai"


def api_key_for(model: str, keys: dict[str, str]) -> str | None:
    """The configured key for a model's provider (LiteLLM falls back to its own env vars)."""
    return keys.get(provider_of(model))


def configured_chat_models(settings: Settings) -> list[str]:
    """The chat chain, skipping models whose provider has no key (when keys come from settings)."""
    keys = provider_keys(settings)
    usable = [m for m in settings.chat_models if provider_of(m) in keys]
    return usable or settings.chat_models
