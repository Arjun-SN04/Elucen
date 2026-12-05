from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_REPO_ROOT = Path(__file__).resolve().parents[4]


class Settings(BaseSettings):
    """All runtime configuration. Values come from environment variables only
    (optionally loaded from the repo-root `.env` during local development)."""

    model_config = SettingsConfigDict(
        env_file=(_REPO_ROOT / ".env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        # An empty value in .env means "not set": use the default.
        env_ignore_empty=True,
    )

    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"

    database_url: str = "postgresql+asyncpg://elucen:elucen@localhost:5432/elucen"
    db_pool_size: int = 10
    # Whether DATABASE_URL points at a transaction-mode pooler that can't keep prepared statements.
    # None = detect (Supabase's pooler). Neon's pooler supports them, so it isn't treated as one.
    database_pooled: bool | None = None

    web_origin: str = "http://localhost:3000"

    # JWT issued by Better Auth (apps/web), verified via its JWKS endpoint.
    auth_jwks_url: str = "http://localhost:3000/api/auth/jwks"
    auth_jwt_issuer: str = "http://localhost:3000"
    auth_jwt_audience: str = "http://localhost:3000"
    auth_jwks_cache_seconds: int = 300
    auth_jwks_min_refetch_seconds: int = 30
    auth_clock_leeway_seconds: int = 30

    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "Elucen <no-reply@elucen.local>"
    smtp_starttls: bool = False

    invitation_ttl_hours: int = Field(default=168, ge=1)

    # Shared secret the collaboration server (apps/collab) sends on internal endpoints.
    # Empty disables those endpoints. Use at least 32 random characters.
    collab_secret: str = ""

    redis_url: str = "redis://localhost:6379/0"

    # Object storage: MinIO locally, Cloudflare R2 in production (S3-compatible).
    s3_endpoint_url: str = "http://localhost:9000"
    # Endpoint the browser uses for presigned URLs; defaults to s3_endpoint_url. Differs inside
    # Docker, where the API reaches MinIO as http://minio:9000 but the browser needs localhost.
    s3_public_endpoint_url: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_bucket: str = "elucen"
    s3_region: str = "us-east-1"
    max_upload_mb: int = Field(default=50, ge=1)
    presigned_url_ttl_seconds: int = Field(default=900, ge=60)

    # Optional proxy for YouTube transcript requests (YouTube blocks many server IPs),
    # e.g. http://user:pass@proxy.example.com:8080
    youtube_proxy_url: str = ""

    # AI providers (LiteLLM). Model names use LiteLLM's "provider/model" form.
    gemini_api_key: str = ""
    openai_api_key: str = ""
    groq_api_key: str = ""
    anthropic_api_key: str = ""
    cohere_api_key: str = ""
    embedding_model: str = "gemini/gemini-embedding-2"
    embedding_batch_size: int = Field(default=64, ge=1, le=250)
    chat_model_primary: str = "groq/openai/gpt-oss-120b"
    # Comma-separated, tried in order when the primary model fails.
    chat_model_fallbacks: str = "gemini/gemini-3.5-flash-lite"
    fast_model: str = "groq/openai/gpt-oss-20b"
    rerank_model: str = "cohere/rerank-v3.5"
    # How much reasoning models (e.g. gpt-oss) think: low | medium | high (empty = provider default).
    # Answers need medium to connect related facts; the fast model's small tasks are fine on low.
    llm_reasoning_effort: str = "medium"
    fast_reasoning_effort: str = "low"
    # Deterministic fake embeddings and answers, for tests, CI and running without API keys.
    llm_fake: bool = False

    # Live web search in answers. "auto" uses Tavily when TAVILY_API_KEY is set (https://tavily.com,
    # free tier), otherwise Groq's built-in browser search with GROQ_API_KEY.
    web_search_provider: Literal["auto", "tavily", "groq", "off"] = "auto"
    tavily_api_key: str = ""
    # Vision model that reads scanned PDF pages.
    ocr_model: str = "gemini/gemini-3.5-flash-lite"
    # PDF parser. "docling" reads layout, tables and scans better but needs the docling extra
    # (`uv sync --extra docling`, or the API image built with INSTALL_DOCLING=true).
    pdf_parser: Literal["pymupdf", "docling"] = "pymupdf"
    web_search_results: int = Field(default=5, ge=1, le=10)

    # Text to speech for audio overviews. "auto" uses OpenAI when OPENAI_API_KEY is set, otherwise
    # Edge TTS (Microsoft's online voices, no key). Voices are for host A and host B; leave them
    # empty for the provider's defaults.
    tts_provider: Literal["auto", "edge", "openai", "off"] = "auto"
    tts_voice_a: str = ""
    tts_voice_b: str = ""

    # Research agent limits, per run.
    research_max_steps: int = Field(default=40, ge=10, le=200)
    research_token_budget: int = Field(default=80_000, ge=5_000)
    research_timeout_seconds: int = Field(default=300, ge=30, le=1800)

    # Retrieval (see docs/RAG.md).
    retrieval_candidates: int = Field(default=40, ge=1)
    rerank_top_n: int = Field(default=20, ge=1)
    context_chunks: int = Field(default=8, ge=1)
    context_token_budget: int = Field(default=6000, ge=500)

    chat_rate_limit_per_minute: int = Field(default=20, ge=1)
    # Langfuse tracing of every AI call; off unless both keys are set.
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    langfuse_host: str = "https://cloud.langfuse.com"
    # Sentry error reporting; off without a DSN.
    sentry_dsn: str = ""
    sentry_traces_sample_rate: float = Field(default=0.0, ge=0, le=1)
    # Requests per minute for each public API key.
    api_rate_limit_per_minute: int = Field(default=60, ge=1)

    # Billing (Stripe). Off unless the secret key, webhook secret and at least one price are set.
    # Prices are the recurring Price ids of the Pro and Team plans (test-mode ids in development).
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_price_pro: str = ""
    stripe_price_team: str = ""

    # Development switch, shared with apps/web. When false, sign-up doesn't need an emailed link
    # and unverified users can accept invitations. Refused in production.
    require_email_verification: bool = True

    @model_validator(mode="after")
    def _verification_required_in_production(self) -> "Settings":
        if self.is_production and not self.require_email_verification:
            raise ValueError("REQUIRE_EMAIL_VERIFICATION can't be false in production.")
        if self.is_production and self.llm_fake:
            raise ValueError("LLM_FAKE can't be true in production.")
        if self.collab_secret and len(self.collab_secret) < 32:
            raise ValueError("COLLAB_SECRET must be at least 32 characters.")
        return self

    @property
    def active_web_search(self) -> Literal["tavily", "groq"] | None:
        """The web search provider in use, or None when web search is off."""
        provider = self.web_search_provider
        if provider == "off":
            return None
        if provider in ("auto", "tavily") and self.tavily_api_key:
            return "tavily"
        if provider in ("auto", "groq") and self.groq_api_key:
            return "groq"
        return None

    @property
    def chat_models(self) -> list[str]:
        fallbacks = [m.strip() for m in self.chat_model_fallbacks.split(",") if m.strip()]
        return [self.chat_model_primary, *fallbacks]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
