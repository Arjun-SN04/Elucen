"""Plan limits, enforced in the API from the database and `usage_events`.

AI tokens are counted per calendar month (UTC) over the features that call chat models: chat,
page AI and database questions (`chat`), the research agent (`agent`), AI columns (`ai_column`)
and answer-quality evaluation runs (`eval`). Embeddings, speech-to-text and text-to-speech are
cheap or counted in other units, so they don't use the token allowance.
"""

import uuid
from dataclasses import asdict, dataclass
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.base import utcnow
from app.db.models import (
    Invitation,
    Plan,
    Source,
    SourceType,
    UsageEvent,
    UsageKind,
    Workspace,
    WorkspaceMember,
)

AI_KINDS = (UsageKind.chat, UsageKind.agent, UsageKind.ai_column, UsageKind.eval)
MB = 1024 * 1024


@dataclass(frozen=True)
class Limits:
    sources: int
    storage_mb: int
    monthly_ai_tokens: int
    members: int


LIMITS: dict[Plan, Limits] = {
    Plan.free: Limits(sources=50, storage_mb=500, monthly_ai_tokens=1_000_000, members=5),
    Plan.pro: Limits(sources=1_000, storage_mb=20_000, monthly_ai_tokens=20_000_000, members=25),
    Plan.team: Limits(sources=10_000, storage_mb=200_000, monthly_ai_tokens=100_000_000, members=200),
}


@dataclass(frozen=True)
class Usage:
    sources: int
    storage_mb: float
    monthly_ai_tokens: int
    members: int

    def as_dict(self) -> dict[str, float]:
        return asdict(self)


class PlanLimitReached(AppError):
    status_code = 402
    code = "plan_limit"


def month_start(now: datetime | None = None) -> datetime:
    now = now or utcnow()
    return datetime(now.year, now.month, 1, tzinfo=UTC)


def limits_for(workspace: Workspace) -> Limits:
    return LIMITS[workspace.plan]


async def source_count(session: AsyncSession, workspace_id: uuid.UUID) -> int:
    # Hidden page sources (chat indexes of pages) aren't user sources.
    return int(
        await session.scalar(
            select(func.count())
            .select_from(Source)
            .where(
                Source.workspace_id == workspace_id,
                Source.archived_at.is_(None),
                Source.type != SourceType.page,
            )
        )
        or 0
    )


async def storage_bytes(session: AsyncSession, workspace_id: uuid.UUID) -> int:
    return int(
        await session.scalar(
            select(func.coalesce(func.sum(Source.size_bytes), 0)).where(
                Source.workspace_id == workspace_id, Source.archived_at.is_(None)
            )
        )
        or 0
    )


async def monthly_ai_tokens(session: AsyncSession, workspace_id: uuid.UUID) -> int:
    return int(
        await session.scalar(
            select(func.coalesce(func.sum(UsageEvent.tokens_in + UsageEvent.tokens_out), 0)).where(
                UsageEvent.workspace_id == workspace_id,
                UsageEvent.kind.in_(AI_KINDS),
                UsageEvent.created_at >= month_start(),
            )
        )
        or 0
    )


async def seat_count(session: AsyncSession, workspace_id: uuid.UUID) -> int:
    """Members plus pending invitations (an invitation holds a seat until it expires)."""
    members = await session.scalar(
        select(func.count()).select_from(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id)
    )
    pending = await session.scalar(
        select(func.count())
        .select_from(Invitation)
        .where(
            Invitation.workspace_id == workspace_id,
            Invitation.accepted_at.is_(None),
            Invitation.expires_at > utcnow(),
        )
    )
    return int(members or 0) + int(pending or 0)


async def usage(session: AsyncSession, workspace: Workspace) -> Usage:
    return Usage(
        sources=await source_count(session, workspace.id),
        storage_mb=round(await storage_bytes(session, workspace.id) / MB, 1),
        monthly_ai_tokens=await monthly_ai_tokens(session, workspace.id),
        members=await seat_count(session, workspace.id),
    )


def _upgrade_hint(workspace: Workspace) -> str:
    return " Upgrade the plan in Settings → Billing." if workspace.plan != Plan.team else ""


async def require_source_room(session: AsyncSession, workspace: Workspace, *, new_bytes: int = 0) -> None:
    limits = limits_for(workspace)
    count = await source_count(session, workspace.id)
    if count >= limits.sources:
        raise PlanLimitReached(
            f"This workspace has reached its limit of {limits.sources} sources.{_upgrade_hint(workspace)}",
            details={"limit": "sources", "max": limits.sources, "used": count},
        )
    if new_bytes:
        used = await storage_bytes(session, workspace.id)
        if used + new_bytes > limits.storage_mb * MB:
            raise PlanLimitReached(
                f"This file would go over the workspace's {limits.storage_mb} MB of storage."
                f"{_upgrade_hint(workspace)}",
                details={"limit": "storage_mb", "max": limits.storage_mb, "used": round(used / MB, 1)},
            )


async def require_ai_tokens(session: AsyncSession, workspace: Workspace) -> None:
    limits = limits_for(workspace)
    used = await monthly_ai_tokens(session, workspace.id)
    if used >= limits.monthly_ai_tokens:
        raise PlanLimitReached(
            f"This workspace has used its {limits.monthly_ai_tokens:,} AI tokens for this month."
            f"{_upgrade_hint(workspace)}",
            details={"limit": "monthly_ai_tokens", "max": limits.monthly_ai_tokens, "used": used},
        )


async def require_seat(session: AsyncSession, workspace: Workspace) -> None:
    limits = limits_for(workspace)
    seats = await seat_count(session, workspace.id)
    if seats >= limits.members:
        raise PlanLimitReached(
            f"This workspace has reached its limit of {limits.members} members, including pending "
            f"invitations.{_upgrade_hint(workspace)}",
            details={"limit": "members", "max": limits.members, "used": seats},
        )
