"""Test fixtures.

- Real Postgres (TEST_DATABASE_URL), schema created once per session.
- Each test runs inside one outer transaction that is rolled back; app sessions
  join it via SAVEPOINTs, so `session.commit()` in routers is safe.
- JWTs are signed with a test Ed25519 key served by an in-memory JWKS.
"""

import os
import time
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from dotenv import dotenv_values
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

import app.db.models  # noqa: F401
from app.core.config import Settings
from app.core.email import OutgoingEmail
from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.core.ratelimit import MemoryRateLimiter
from app.core.security import JWKSVerifier
from app.db.base import Base
from app.db.models import Role, UserProfile, WorkspaceMember
from app.llm.services import AIServices, build_ai_services
from app.main import create_app

ISSUER = "http://auth.test"
AUDIENCE = "http://auth.test"
_ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"
TEST_DATABASE_URL = (
    os.environ.get("TEST_DATABASE_URL")
    or (dotenv_values(_ROOT_ENV).get("TEST_DATABASE_URL") if _ROOT_ENV.exists() else None)
    or "postgresql+asyncpg://elucen:elucen@localhost:5432/elucen_test"
)

# The tests drop and recreate every table. Never let that happen to a cloud database.
_TEST_HOST = (urlsplit(TEST_DATABASE_URL).hostname or "").lower()
if _TEST_HOST not in {"localhost", "127.0.0.1", "::1", "postgres"}:
    raise RuntimeError(
        f"TEST_DATABASE_URL points at {_TEST_HOST!r}. The tests wipe their database, so they only run "
        "against a local Postgres (localhost or the compose 'postgres' service)."
    )


class SigningKey:
    def __init__(self) -> None:
        self.private = Ed25519PrivateKey.generate()
        self.kid = uuid.uuid4().hex

    def jwk(self) -> dict[str, Any]:
        data: dict[str, Any] = jwt.algorithms.OKPAlgorithm.to_jwk(self.private.public_key(), as_dict=True)
        return {**data, "kid": self.kid, "alg": "EdDSA", "use": "sig"}


@dataclass
class FakeJWKS:
    keys: list[SigningKey] = field(default_factory=lambda: [SigningKey()])
    fetches: int = 0

    async def __call__(self) -> dict[str, Any]:
        self.fetches += 1
        return {"keys": [k.jwk() for k in self.keys]}

    @property
    def current(self) -> SigningKey:
        return self.keys[-1]


@dataclass(frozen=True)
class FakeUser:
    id: str
    email: str
    name: str
    verified: bool = True


class TokenFactory:
    def __init__(self, jwks: FakeJWKS) -> None:
        self.jwks = jwks

    def make(
        self,
        user: FakeUser,
        *,
        key: SigningKey | None = None,
        expires_in: int = 900,
        issuer: str = ISSUER,
        audience: str = AUDIENCE,
        **extra: Any,
    ) -> str:
        key = key or self.jwks.current
        now = int(time.time())
        claims = {
            "sub": user.id,
            "email": user.email,
            "name": user.name,
            "image": None,
            "email_verified": user.verified,
            "iat": now,
            "exp": now + expires_in,
            "iss": issuer,
            "aud": audience,
            **extra,
        }
        return jwt.encode(claims, key.private, algorithm="EdDSA", headers={"kid": key.kid})

    def headers(self, user: FakeUser, **kwargs: Any) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.make(user, **kwargs)}"}


class FakeStorage:
    """In-memory object storage. Tests "upload" by writing to `objects`."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.deleted: list[str] = []

    async def presigned_put(self, key: str, *, content_type: str, content_length: int) -> str:
        return f"http://storage.test/{key}?put&type={content_type}&length={content_length}"

    async def presigned_get(self, key: str, *, filename: str | None = None) -> str:
        return f"http://storage.test/{key}?get"

    async def get(self, key: str) -> bytes:
        return self.objects[key]

    async def put(self, key: str, data: bytes, *, content_type: str) -> None:
        self.objects[key] = data

    async def size(self, key: str) -> int | None:
        data = self.objects.get(key)
        return None if data is None else len(data)

    async def delete(self, key: str) -> None:
        self.deleted.append(key)
        self.objects.pop(key, None)


class FakeEmailSender:
    def __init__(self) -> None:
        self.sent: list[OutgoingEmail] = []

    async def send(self, email: OutgoingEmail) -> None:
        self.sent.append(email)


@pytest.fixture(scope="session")
async def engine() -> AsyncIterator[AsyncEngine]:
    eng = create_async_engine(TEST_DATABASE_URL)
    async with eng.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield eng
    await eng.dispose()


@pytest.fixture
async def connection(engine: AsyncEngine) -> AsyncIterator[AsyncConnection]:
    async with engine.connect() as conn:
        trans = await conn.begin()
        yield conn
        await trans.rollback()


@pytest.fixture
def sessionmaker(connection: AsyncConnection) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=connection,
        expire_on_commit=False,
        autoflush=False,
        join_transaction_mode="create_savepoint",
    )


@pytest.fixture
async def db(sessionmaker: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    async with sessionmaker() as session:
        yield session


@pytest.fixture
def jwks() -> FakeJWKS:
    return FakeJWKS()


@pytest.fixture
def tokens(jwks: FakeJWKS) -> TokenFactory:
    return TokenFactory(jwks)


@pytest.fixture
def emails() -> FakeEmailSender:
    return FakeEmailSender()


@pytest.fixture
def storage() -> FakeStorage:
    return FakeStorage()


@pytest.fixture
def jobs() -> RecordingJobQueue:
    return RecordingJobQueue()


@pytest.fixture
def events() -> MemoryEventBus:
    return MemoryEventBus()


@pytest.fixture
def ai() -> AIServices:
    return build_ai_services(Settings(llm_fake=True))


@pytest.fixture
def billing() -> Any:
    """The billing gateway; None (billing off) unless a test module overrides this fixture."""
    return None


@pytest.fixture
def settings_overrides() -> dict[str, Any]:
    """Extra Settings fields; override with `@pytest.mark.parametrize("settings_overrides", [...])`."""
    return {}


@pytest.fixture
async def client(
    sessionmaker: async_sessionmaker[AsyncSession],
    jwks: FakeJWKS,
    emails: FakeEmailSender,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    events: MemoryEventBus,
    ai: AIServices,
    settings_overrides: dict[str, Any],
    billing: Any,
) -> AsyncIterator[httpx.AsyncClient]:
    settings = Settings(
        environment="test",
        database_url=TEST_DATABASE_URL,
        auth_jwt_issuer=ISSUER,
        auth_jwt_audience=AUDIENCE,
        web_origin="http://web.test",
        # Explicit, so a developer's REQUIRE_EMAIL_VERIFICATION=false in .env doesn't leak in.
        **{"require_email_verification": True, **settings_overrides},
    )
    application = create_app(settings)
    # ASGITransport doesn't run the lifespan; wire state directly.
    application.state.sessionmaker = sessionmaker
    application.state.jwks_verifier = JWKSVerifier(
        jwks, issuer=ISSUER, audience=AUDIENCE, min_refetch_seconds=0
    )
    application.state.email_sender = emails
    application.state.storage = storage
    application.state.job_queue = jobs
    application.state.event_bus = events
    application.state.ai = ai
    application.state.billing = billing
    application.state.rate_limiter = MemoryRateLimiter()
    transport = httpx.ASGITransport(app=application, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://api.test/v1") as c:
        yield c


ALICE = FakeUser(id="user_alice", email="alice@example.com", name="Alice")
BOB = FakeUser(id="user_bob", email="bob@example.com", name="Bob")
CAROL = FakeUser(id="user_carol", email="carol@example.com", name="Carol")
DAVE = FakeUser(id="user_dave", email="dave@example.com", name="Dave")


async def add_member(db: AsyncSession, workspace_id: str | uuid.UUID, user: FakeUser, role: Role) -> None:
    await db.merge(UserProfile(id=user.id, email=user.email, name=user.name))
    db.add(WorkspaceMember(workspace_id=uuid.UUID(str(workspace_id)), user_id=user.id, role=role))
    await db.commit()


async def create_workspace(
    client: httpx.AsyncClient, tokens: TokenFactory, user: FakeUser, name: str = "Team"
) -> str:
    resp = await client.post("/workspaces", json={"name": name}, headers=tokens.headers(user))
    assert resp.status_code == 201, resp.text
    workspace_id: str = resp.json()["id"]
    return workspace_id
