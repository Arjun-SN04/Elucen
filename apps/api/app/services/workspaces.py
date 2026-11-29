import re
import secrets
import unicodedata
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict
from app.core.security import AuthUser
from app.db.models import Role, Workspace, WorkspaceMember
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
) -> Workspace:
    if name is not None:
        workspace.name = name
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
