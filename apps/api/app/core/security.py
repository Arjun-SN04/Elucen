"""Verification of Better Auth JWTs against its JWKS endpoint.

Keys are cached for `cache_seconds`. A token signed with an unknown `kid`
triggers a refetch (at most once per `min_refetch_seconds`), so key rotation
on the auth server is picked up without a restart.
"""

import asyncio
import time
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import jwt
import structlog
from pydantic import BaseModel, ValidationError

from app.core.errors import NotAuthenticated

log = structlog.get_logger(__name__)

JWKSFetcher = Callable[[], Awaitable[dict[str, Any]]]

ALLOWED_ALGORITHMS = frozenset({"EdDSA", "RS256", "ES256", "PS256"})


class AuthUser(BaseModel):
    """The authenticated user, taken from the JWT claims."""

    id: str
    email: str
    name: str | None = None
    image: str | None = None
    email_verified: bool = False


def http_jwks_fetcher(url: str, timeout: float = 5.0) -> JWKSFetcher:
    async def fetch() -> dict[str, Any]:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            data: dict[str, Any] = resp.json()
            return data

    return fetch


class JWKSVerifier:
    def __init__(
        self,
        fetcher: JWKSFetcher,
        *,
        issuer: str,
        audience: str,
        cache_seconds: int = 300,
        min_refetch_seconds: int = 30,
        leeway_seconds: int = 30,
    ) -> None:
        self._fetcher = fetcher
        self._issuer = issuer
        self._audience = audience
        self._cache_seconds = cache_seconds
        self._min_refetch_seconds = min_refetch_seconds
        self._leeway = leeway_seconds
        self._keys: dict[str, jwt.PyJWK] = {}
        self._fetched_at: float | None = None
        self._lock = asyncio.Lock()

    async def _refresh(self, *, force: bool) -> None:
        async with self._lock:
            now = time.monotonic()
            if self._fetched_at is not None:
                age = now - self._fetched_at
                if not force and age < self._cache_seconds:
                    return
                if force and age < self._min_refetch_seconds:
                    return
            try:
                data = await self._fetcher()
            except Exception as exc:  # network/HTTP errors
                log.warning("jwks_fetch_failed", error=str(exc))
                if not self._keys:
                    raise NotAuthenticated("Authentication service unavailable.") from exc
                return
            keys: dict[str, jwt.PyJWK] = {}
            for raw in data.get("keys", []):
                try:
                    key = jwt.PyJWK(raw)
                except jwt.PyJWTError:
                    continue
                kid = raw.get("kid")
                if kid and key.algorithm_name in ALLOWED_ALGORITHMS:
                    keys[kid] = key
            self._keys = keys
            self._fetched_at = now

    async def _key_for(self, kid: str) -> jwt.PyJWK:
        await self._refresh(force=False)
        key = self._keys.get(kid)
        if key is None:
            await self._refresh(force=True)
            key = self._keys.get(kid)
        if key is None:
            raise NotAuthenticated("Invalid token.")
        return key

    async def verify(self, token: str) -> AuthUser:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as exc:
            raise NotAuthenticated("Invalid token.") from exc
        kid = header.get("kid")
        if not isinstance(kid, str):
            raise NotAuthenticated("Invalid token.")
        key = await self._key_for(kid)
        try:
            claims = jwt.decode(
                token,
                key=key.key,
                algorithms=[key.algorithm_name],
                audience=self._audience,
                issuer=self._issuer,
                leeway=self._leeway,
                options={"require": ["exp", "iat", "sub"]},
            )
        except jwt.ExpiredSignatureError as exc:
            raise NotAuthenticated("Token expired.", code="token_expired") from exc
        except jwt.PyJWTError as exc:
            raise NotAuthenticated("Invalid token.") from exc
        try:
            return AuthUser(
                id=claims["sub"],
                email=str(claims.get("email", "")).lower(),
                name=claims.get("name"),
                image=claims.get("image"),
                email_verified=bool(claims.get("email_verified", False)),
            )
        except (ValidationError, KeyError) as exc:
            raise NotAuthenticated("Invalid token.") from exc
