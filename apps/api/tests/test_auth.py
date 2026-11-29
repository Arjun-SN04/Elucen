import time

import httpx
import jwt
import pytest

from app.core.errors import NotAuthenticated
from app.core.security import JWKSVerifier
from tests.conftest import ALICE, AUDIENCE, ISSUER, FakeJWKS, SigningKey, TokenFactory


async def test_health(client: httpx.AsyncClient) -> None:
    resp = await client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}
    assert resp.headers["x-request-id"]


async def test_ready_checks_database(client: httpx.AsyncClient) -> None:
    resp = await client.get("/ready")
    assert resp.status_code == 200


async def test_request_id_is_propagated(client: httpx.AsyncClient) -> None:
    resp = await client.get("/health", headers={"X-Request-ID": "abc123"})
    assert resp.headers["x-request-id"] == "abc123"


async def test_missing_token_is_401_with_error_shape(client: httpx.AsyncClient) -> None:
    resp = await client.get("/me")
    assert resp.status_code == 401
    body = resp.json()
    assert body["error"]["code"] == "not_authenticated"
    assert set(body["error"]) == {"code", "message", "details"}


@pytest.mark.parametrize("value", ["Bearer", "Bearer not-a-jwt", "Basic abc", "Bearer a.b.c"])
async def test_malformed_tokens_rejected(client: httpx.AsyncClient, value: str) -> None:
    resp = await client.get("/me", headers={"Authorization": value})
    assert resp.status_code == 401


async def test_expired_token(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    resp = await client.get("/me", headers=tokens.headers(ALICE, expires_in=-3600))
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "token_expired"


@pytest.mark.parametrize("field", ["issuer", "audience"])
async def test_wrong_issuer_or_audience(client: httpx.AsyncClient, tokens: TokenFactory, field: str) -> None:
    resp = await client.get("/me", headers=tokens.headers(ALICE, **{field: "http://evil.test"}))
    assert resp.status_code == 401


async def test_token_signed_by_unknown_key(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    resp = await client.get("/me", headers=tokens.headers(ALICE, key=SigningKey()))
    assert resp.status_code == 401


async def test_token_with_alg_none_rejected(client: httpx.AsyncClient, jwks: FakeJWKS) -> None:
    now = int(time.time())
    token = jwt.encode(
        {"sub": ALICE.id, "email": ALICE.email, "iat": now, "exp": now + 60, "iss": ISSUER, "aud": AUDIENCE},
        key=None,
        algorithm="none",
        headers={"kid": jwks.current.kid},
    )
    resp = await client.get("/me", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 401


async def test_valid_token(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    resp = await client.get("/me", headers=tokens.headers(ALICE))
    assert resp.status_code == 200
    assert resp.json()["user"]["email"] == ALICE.email


async def test_jwks_rotation_is_picked_up() -> None:
    jwks = FakeJWKS()
    verifier = JWKSVerifier(jwks, issuer=ISSUER, audience=AUDIENCE, min_refetch_seconds=0)
    tokens = TokenFactory(jwks)

    assert (await verifier.verify(tokens.make(ALICE))).id == ALICE.id
    assert jwks.fetches == 1
    # Cached: no refetch for a known kid.
    await verifier.verify(tokens.make(ALICE))
    assert jwks.fetches == 1

    jwks.keys.append(SigningKey())  # auth server rotates to a new key
    assert (await verifier.verify(tokens.make(ALICE))).id == ALICE.id
    assert jwks.fetches == 2

    jwks.keys = [jwks.current]  # old key retired
    old_key_token = tokens.make(ALICE, key=SigningKey())
    with pytest.raises(NotAuthenticated):
        await verifier.verify(old_key_token)


async def test_unknown_kid_refetch_is_rate_limited() -> None:
    jwks = FakeJWKS()
    verifier = JWKSVerifier(jwks, issuer=ISSUER, audience=AUDIENCE, min_refetch_seconds=3600)
    tokens = TokenFactory(jwks)
    await verifier.verify(tokens.make(ALICE))
    for _ in range(3):
        with pytest.raises(NotAuthenticated):
            await verifier.verify(tokens.make(ALICE, key=SigningKey()))
    assert jwks.fetches == 1
