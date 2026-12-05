"""The AI components a request or task needs, built once from settings."""

from dataclasses import dataclass

from app.core.config import Settings
from app.llm.client import ChatModel, FakeChat, LiteLLMChat
from app.llm.models import configured_chat_models, provider_keys
from app.llm.tts import TTS, EdgeTTS, FakeTTS, OpenAITTS
from app.rag.embedding import Embedder, FakeEmbedder, LiteLLMEmbedder
from app.rag.parsing.docling_pdf import PdfConverter, load_docling
from app.rag.parsing.media import (
    FakePageReader,
    FakeTranscriber,
    GeminiPageReader,
    GroqWhisper,
    PageReader,
    Transcriber,
)
from app.rag.rerank import LiteLLMReranker, NoopReranker, Reranker
from app.rag.web_search import FakeWebSearch, GroqBrowserSearch, TavilySearch, WebSearch


@dataclass(frozen=True)
class AIServices:
    embedder: Embedder
    chat: ChatModel
    fast: ChatModel
    reranker: Reranker
    # None when no web search provider is configured.
    web: WebSearch | None = None


def build_ai_services(settings: Settings) -> AIServices:
    if settings.llm_fake:
        fake = FakeChat()
        return AIServices(
            embedder=FakeEmbedder(), chat=fake, fast=fake, reranker=NoopReranker(), web=FakeWebSearch()
        )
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
        web=_web_search(settings),
    )


def _web_search(settings: Settings) -> WebSearch | None:
    match settings.active_web_search:
        case "tavily":
            return TavilySearch(settings.tavily_api_key)
        case "groq":
            return GroqBrowserSearch(settings.groq_api_key)
        case _:
            return None


@dataclass(frozen=True)
class MediaServices:
    transcriber: Transcriber | None
    page_reader: PageReader | None
    pdf_converter: PdfConverter | None = None


def build_media_services(settings: Settings) -> MediaServices:
    """Speech-to-text (Groq Whisper) and scanned-page OCR (Gemini), when keys are configured."""
    pdf_converter = load_docling() if settings.pdf_parser == "docling" else None
    if settings.llm_fake:
        return MediaServices(
            transcriber=FakeTranscriber(), page_reader=FakePageReader(), pdf_converter=pdf_converter
        )
    return MediaServices(
        pdf_converter=pdf_converter,
        transcriber=GroqWhisper(settings.groq_api_key) if settings.groq_api_key else None,
        page_reader=GeminiPageReader(settings.ocr_model, settings.gemini_api_key)
        if settings.gemini_api_key
        else None,
    )


EDGE_VOICES = ("en-US-AndrewMultilingualNeural", "en-US-AvaMultilingualNeural")
OPENAI_VOICES = ("onyx", "nova")


def build_tts(settings: Settings) -> TTS | None:
    """The speech provider for audio overviews, or None when it's turned off."""
    if settings.llm_fake:
        return FakeTTS()
    provider = settings.tts_provider
    if provider == "off":
        return None
    if provider == "openai" or (provider == "auto" and settings.openai_api_key):
        if not settings.openai_api_key:
            return None
        return OpenAITTS(
            settings.openai_api_key,
            settings.tts_voice_a or OPENAI_VOICES[0],
            settings.tts_voice_b or OPENAI_VOICES[1],
        )
    return EdgeTTS(settings.tts_voice_a or EDGE_VOICES[0], settings.tts_voice_b or EDGE_VOICES[1])
