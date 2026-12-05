"""Workspace API keys for the public API.

A key looks like `elk_<8 hex>_<secret>`. Only the SHA-256 hash of the whole key is stored, with
the `elk_<8 hex>` prefix shown in lists so people can tell keys apart. The full key is returned
once, when it is created.

A request made with a key acts as the member who created it, with that member's current role in
the key's workspace. A key stops working when it's revoked or its creator leaves the workspace.
"""

import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, NotAuthenticated, NotFound
from app.db.base import utcnow
from app.db.models import ApiKey, Role, UserProfile, Workspace, WorkspaceMember

KEY_PREFIX = "elk_"
MAX_KEYS_PER_WORKSPACE = 25
# last_used_at is written at most this often per key, so busy keys don't write on every request.
LAST_USED_RESOLUTION = timedelta(minutes=1)


def hash_key(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def generate_key() -> tuple[str, str]:
    """A new (full key, visible prefix)."""
    prefix = f"{KEY_PREFIX}{secrets.token_hex(4)}"
    return f"{prefix}_{secrets.token_urlsafe(32)}", prefix


def looks_like_key(token: str) -> bool:
    return token.startswith(KEY_PREFIX) and len(token) < 200


async def list_keys(session: AsyncSession, workspace_id: uuid.UUID) -> list[ApiKey]:
    return list(
        (
            await session.scalars(
                select(ApiKey).where(ApiKey.workspace_id == workspace_id).order_by(ApiKey.created_at.desc())
            )
        ).all()
    )


async def create_key(
    session: AsyncSession, workspace_id: uuid.UUID, user_id: str, name: str
) -> tuple[ApiKey, str]:
    active = await session.scalar(
        select(func.count())
        .select_from(ApiKey)
        .where(ApiKey.workspace_id == workspace_id, ApiKey.revoked_at.is_(None))
    )
    if (active or 0) >= MAX_KEYS_PER_WORKSPACE:
        raise AppError(
            f"A workspace can have up to {MAX_KEYS_PER_WORKSPACE} active API keys. Revoke one first.",
            code="too_many_keys",
            status_code=409,
        )
    raw, prefix = generate_key()
    key = ApiKey(
        workspace_id=workspace_id,
        created_by=user_id,
        name=name.strip()[:100] or "API key",
        prefix=prefix,
        key_hash=hash_key(raw),
    )
    session.add(key)
    await session.flush()
    return key, raw


async def revoke_key(session: AsyncSession, workspace_id: uuid.UUID, key_id: uuid.UUID) -> ApiKey:
    key = await session.scalar(select(ApiKey).where(ApiKey.id == key_id, ApiKey.workspace_id == workspace_id))
    if key is None:
        raise NotFound("API key not found.")
    if key.revoked_at is None:
        key.revoked_at = utcnow()
    return key


@dataclass(frozen=True)
class KeyAccess:
    key: ApiKey
    workspace: Workspace
    role: Role
    email: str
    name: str | None


async def authenticate(session: AsyncSession, raw: str) -> KeyAccess:
    """The key's workspace and its creator's role, or NotAuthenticated."""
    key = await session.scalar(select(ApiKey).where(ApiKey.key_hash == hash_key(raw)))
    if key is None or key.revoked_at is not None:
        raise NotAuthenticated("Invalid or revoked API key.")
    row = (
        await session.execute(
            select(Workspace, WorkspaceMember.role)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
            .where(Workspace.id == key.workspace_id, WorkspaceMember.user_id == key.created_by)
        )
    ).first()
    if row is None:
        raise NotAuthenticated("This API key's creator is no longer a member of its workspace.")
    profile = await session.get(UserProfile, key.created_by)
    now = utcnow()
    if key.last_used_at is None or now - key.last_used_at >= LAST_USED_RESOLUTION:
        key.last_used_at = now
    return KeyAccess(
        key=key,
        workspace=row[0],
        role=row[1],
        email=profile.email if profile else "",
        name=profile.name if profile else None,
    )
