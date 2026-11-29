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
    )

    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"

    database_url: str = "postgresql+asyncpg://elucen:elucen@localhost:5432/elucen"
    db_pool_size: int = 10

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

    # Development switch, shared with apps/web. When false, sign-up doesn't need an emailed link
    # and unverified users can accept invitations. Refused in production.
    require_email_verification: bool = True

    @model_validator(mode="after")
    def _verification_required_in_production(self) -> "Settings":
        if self.is_production and not self.require_email_verification:
            raise ValueError("REQUIRE_EMAIL_VERIFICATION can't be false in production.")
        return self

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
