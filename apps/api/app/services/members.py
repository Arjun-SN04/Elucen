"""Membership management and role rules.

Rules (owner > admin > editor > viewer):
- Only owners may grant the owner role or change/remove an owner.
- Admins may manage members ranked below them (editors, viewers), never other admins.
- Any member may leave (remove themselves).
- A workspace always keeps at least one owner.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, Forbidden, NotFound
from app.db.models import Role, UserProfile, Workspace, WorkspaceMember
from app.services.pagination import DEFAULT_LIMIT, decode_cursor, encode_cursor


@dataclass(frozen=True)
class MemberView:
    user_id: str
    email: str
    name: str | None
    image: str | None
    role: Role
    joined_at: datetime


async def list_members(
    session: AsyncSession, workspace_id: uuid.UUID, *, cursor: str | None, limit: int = DEFAULT_LIMIT
) -> tuple[list[MemberView], str | None]:
    stmt = (
        select(WorkspaceMember, UserProfile)
        .outerjoin(UserProfile, UserProfile.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == workspace_id)
        .order_by(WorkspaceMember.joined_at, WorkspaceMember.user_id)
        .limit(limit + 1)
    )
    after = decode_cursor(cursor)
    if after is not None:
        joined = datetime.fromisoformat(str(after.get("j")))
        uid = str(after.get("u"))
        stmt = stmt.where(
            (WorkspaceMember.joined_at > joined)
            | ((WorkspaceMember.joined_at == joined) & (WorkspaceMember.user_id > uid))
        )
    rows = (await session.execute(stmt)).all()
    items = [
        MemberView(
            user_id=m.user_id,
            email=p.email if p else "",
            name=p.name if p else None,
            image=p.image if p else None,
            role=m.role,
            joined_at=m.joined_at,
        )
        for m, p in rows[:limit]
    ]
    next_cursor = (
        encode_cursor({"j": items[-1].joined_at.isoformat(), "u": items[-1].user_id})
        if len(rows) > limit
        else None
    )
    return items, next_cursor


async def _get_member_for_update(
    session: AsyncSession, workspace_id: uuid.UUID, user_id: str
) -> WorkspaceMember:
    member = await session.scalar(
        select(WorkspaceMember)
        .where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id)
        .with_for_update()
    )
    if member is None:
        raise NotFound("Member not found.")
    return member


async def _owner_count(session: AsyncSession, workspace_id: uuid.UUID) -> int:
    # Lock the owner rows so two concurrent demotions can't remove the last owner.
    owners = (
        await session.scalars(
            select(WorkspaceMember.user_id)
            .where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.role == Role.owner)
            .with_for_update()
        )
    ).all()
    return len(owners)


def _check_can_manage(actor_role: Role, target_role: Role) -> None:
    if actor_role == Role.owner:
        return
    if not actor_role.at_least(Role.admin) or target_role.rank >= actor_role.rank:
        raise Forbidden("You don't have permission to manage this member.")


async def _ensure_not_last_owner(session: AsyncSession, workspace_id: uuid.UUID) -> None:
    if await _owner_count(session, workspace_id) <= 1:
        raise AppError(
            "A workspace must have at least one owner. Make someone else an owner first.",
            code="last_owner",
            status_code=409,
        )


async def _repoint_owner_id(session: AsyncSession, workspace: Workspace, leaving_user: str) -> None:
    if workspace.owner_id != leaving_user:
        return
    next_owner = await session.scalar(
        select(WorkspaceMember.user_id)
        .where(
            WorkspaceMember.workspace_id == workspace.id,
            WorkspaceMember.role == Role.owner,
            WorkspaceMember.user_id != leaving_user,
        )
        .order_by(WorkspaceMember.joined_at)
        .limit(1)
    )
    if next_owner is not None:
        workspace.owner_id = next_owner


async def change_role(
    session: AsyncSession,
    workspace: Workspace,
    *,
    actor_id: str,
    actor_role: Role,
    target_user_id: str,
    new_role: Role,
) -> MemberView:
    target = await _get_member_for_update(session, workspace.id, target_user_id)
    if new_role == Role.owner and actor_role != Role.owner:
        raise Forbidden("Only owners can grant the owner role.")
    _check_can_manage(actor_role, target.role)
    if target.role == Role.owner and new_role != Role.owner:
        await _ensure_not_last_owner(session, workspace.id)
        await _repoint_owner_id(session, workspace, target.user_id)
    target.role = new_role
    await session.flush()
    profile = await session.get(UserProfile, target.user_id)
    return MemberView(
        user_id=target.user_id,
        email=profile.email if profile else "",
        name=profile.name if profile else None,
        image=profile.image if profile else None,
        role=target.role,
        joined_at=target.joined_at,
    )


async def remove_member(
    session: AsyncSession,
    workspace: Workspace,
    *,
    actor_id: str,
    actor_role: Role,
    target_user_id: str,
) -> None:
    target = await _get_member_for_update(session, workspace.id, target_user_id)
    if target.user_id != actor_id:
        _check_can_manage(actor_role, target.role)
    if target.role == Role.owner:
        await _ensure_not_last_owner(session, workspace.id)
        await _repoint_owner_id(session, workspace, target.user_id)
    await session.delete(target)
    await session.flush()
