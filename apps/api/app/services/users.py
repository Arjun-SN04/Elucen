import uuid

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import AuthUser
from app.db.models import UserProfile, WorkspaceMember
from app.services.workspaces import create_workspace


async def sync_profile(session: AsyncSession, user: AuthUser) -> None:
    """Upsert the user's profile mirror from JWT claims (no-op when unchanged)."""
    stmt = insert(UserProfile).values(id=user.id, email=user.email, name=user.name, image=user.image)
    stmt = stmt.on_conflict_do_update(
        index_elements=[UserProfile.id],
        set_={
            "email": stmt.excluded.email,
            "name": stmt.excluded.name,
            "image": stmt.excluded.image,
            "updated_at": func.now(),
        },
        where=(
            UserProfile.email.is_distinct_from(stmt.excluded.email)
            | UserProfile.name.is_distinct_from(stmt.excluded.name)
            | UserProfile.image.is_distinct_from(stmt.excluded.image)
        ),
    )
    await session.execute(stmt)


def _personal_workspace_name(user: AuthUser) -> str:
    base = (user.name or "").strip() or user.email.split("@")[0] or "My"
    return f"{base}'s workspace"[:100]


async def ensure_default_workspace(session: AsyncSession, user: AuthUser) -> uuid.UUID:
    """Return the user's default workspace, creating a personal one on first sign-in.

    Idempotent and safe under concurrent calls (transaction-scoped advisory lock
    on the user id)."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"default-workspace:{user.id}"},
    )
    rank = func.array_position(
        text("ARRAY['owner','admin','editor','viewer']::workspace_role[]"), WorkspaceMember.role
    )
    existing = await session.scalar(
        select(WorkspaceMember.workspace_id)
        .where(WorkspaceMember.user_id == user.id)
        .order_by(rank, WorkspaceMember.joined_at)
        .limit(1)
    )
    if existing is not None:
        return existing
    workspace = await create_workspace(session, user, name=_personal_workspace_name(user))
    return workspace.id
