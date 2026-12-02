import re
import secrets
import unicodedata
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, Conflict, NotFound
from app.core.security import AuthUser
from app.db.models import (
    Chunk,
    Conversation,
    MessageRole,
    Role,
    Source,
    SourceStatus,
    SourceType,
    UsageEvent,
    Workspace,
    WorkspaceMember,
)
from app.db.models import Message as ChatMessage
from app.services.pagination import DEFAULT_LIMIT, decode_cursor, encode_cursor


@dataclass(frozen=True)
class WorkspaceWithRole:
    workspace: Workspace
    role: Role


def slugify(name: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")
    return slug[:48] or "workspace"


def _unique_slug(name: str) -> str:
    return f"{slugify(name)}-{secrets.token_hex(3)}"


async def create_workspace(
    session: AsyncSession, user: AuthUser, *, name: str, icon: str | None = None
) -> Workspace:
    workspace = Workspace(name=name, icon=icon, slug=_unique_slug(name), owner_id=user.id)
    session.add(workspace)
    await session.flush()
    session.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=Role.owner))
    await session.flush()
    return workspace


async def get_membership(
    session: AsyncSession, workspace_id: uuid.UUID, user_id: str
) -> WorkspaceWithRole | None:
    row = (
        await session.execute(
            select(Workspace, WorkspaceMember.role)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
            .where(Workspace.id == workspace_id, WorkspaceMember.user_id == user_id)
        )
    ).first()
    if row is None:
        return None
    return WorkspaceWithRole(workspace=row[0], role=row[1])


async def list_workspaces(
    session: AsyncSession, user_id: str, *, cursor: str | None, limit: int = DEFAULT_LIMIT
) -> tuple[list[WorkspaceWithRole], str | None]:
    stmt = (
        select(Workspace, WorkspaceMember.role)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where(WorkspaceMember.user_id == user_id)
        .order_by(Workspace.id)
        .limit(limit + 1)
    )
    after = decode_cursor(cursor)
    if after is not None:
        stmt = stmt.where(Workspace.id > uuid.UUID(str(after.get("id"))))
    rows = (await session.execute(stmt)).all()
    items = [WorkspaceWithRole(workspace=r[0], role=r[1]) for r in rows[:limit]]
    next_cursor = encode_cursor({"id": items[-1].workspace.id}) if len(rows) > limit else None
    return items, next_cursor


async def update_workspace(
    session: AsyncSession,
    workspace: Workspace,
    *,
    name: str | None = None,
    icon: str | None = None,
    slug: str | None = None,
    clear_icon: bool = False,
    description: str | None = None,
    starter_questions: list[str] | None = None,
    answer_settings: dict[str, Any] | None = None,
) -> Workspace:
    if name is not None:
        workspace.name = name
    if description is not None:
        workspace.description = description or None
    if starter_questions is not None:
        workspace.starter_questions = list(dict.fromkeys(q for q in starter_questions if q))
    if answer_settings is not None:
        workspace.answer_settings = answer_settings
    if icon is not None or clear_icon:
        workspace.icon = icon
    if slug is not None and slug != workspace.slug:
        taken = await session.scalar(select(Workspace.id).where(Workspace.slug == slug))
        if taken is not None:
            raise Conflict("That workspace URL is already taken.", code="slug_taken")
        workspace.slug = slug
    try:
        await session.flush()
    except IntegrityError as exc:
        raise Conflict("That workspace URL is already taken.", code="slug_taken") from exc
    return workspace


async def delete_workspace(session: AsyncSession, workspace: Workspace) -> None:
    await session.delete(workspace)
    await session.flush()


@dataclass(frozen=True)
class Usage:
    sources: int
    sources_ready: int
    passages: int
    storage_bytes: int
    conversations: int
    members: int
    answers_this_month: int
    tokens_this_month: int


async def usage(session: AsyncSession, workspace_id: uuid.UUID) -> Usage:
    """Counts for the settings page. Archived sources are excluded."""
    live = (Source.workspace_id == workspace_id, Source.archived_at.is_(None), Source.type != SourceType.page)
    sources, ready, storage = (
        await session.execute(
            select(
                func.count(Source.id),
                func.count(Source.id).filter(Source.status == SourceStatus.ready),
                func.coalesce(func.sum(Source.size_bytes), 0),
            ).where(*live)
        )
    ).one()
    passages = await session.scalar(
        select(func.count(Chunk.id))
        .join(Source, Source.id == Chunk.source_id)
        .where(Chunk.workspace_id == workspace_id, *live)
    )
    conversations = await session.scalar(
        select(func.count(Conversation.id)).where(Conversation.workspace_id == workspace_id)
    )
    members = await session.scalar(
        select(func.count()).select_from(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id)
    )
    month_start = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    answers = await session.scalar(
        select(func.count(ChatMessage.id)).where(
            ChatMessage.workspace_id == workspace_id,
            ChatMessage.role == MessageRole.assistant,
            ChatMessage.created_at >= month_start,
        )
    )
    tokens = await session.scalar(
        select(func.coalesce(func.sum(UsageEvent.tokens_in + UsageEvent.tokens_out), 0)).where(
            UsageEvent.workspace_id == workspace_id, UsageEvent.created_at >= month_start
        )
    )
    return Usage(
        sources=int(sources),
        sources_ready=int(ready),
        passages=int(passages or 0),
        storage_bytes=int(storage or 0),
        conversations=int(conversations or 0),
        members=int(members or 0),
        answers_this_month=int(answers or 0),
        tokens_this_month=int(tokens or 0),
    )


async def transfer_ownership(
    session: AsyncSession, workspace: Workspace, *, actor_id: str, new_owner_id: str
) -> Role:
    """Make another member the owner. The current owner becomes an admin. Returns the actor's new role."""
    if new_owner_id == actor_id:
        raise AppError("You already own this workspace.", code="already_owner")
    members = {
        m.user_id: m
        for m in (
            await session.scalars(
                select(WorkspaceMember)
                .where(
                    WorkspaceMember.workspace_id == workspace.id,
                    WorkspaceMember.user_id.in_([actor_id, new_owner_id]),
                )
                .with_for_update()
            )
        ).all()
    }
    target = members.get(new_owner_id)
    actor = members.get(actor_id)
    if target is None:
        raise NotFound("That person isn't a member of this workspace.")
    if actor is None or actor.role != Role.owner:
        raise AppError("Only an owner can transfer ownership.", code="not_owner", status_code=403)
    target.role = Role.owner
    actor.role = Role.admin
    workspace.owner_id = new_owner_id
    await session.flush()
    return Role.admin
