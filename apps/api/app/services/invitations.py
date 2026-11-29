import hashlib
import html
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Literal

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.email import OutgoingEmail
from app.core.errors import AppError, Conflict, Forbidden, NotFound
from app.core.security import AuthUser
from app.db.base import utcnow
from app.db.models import Invitation, Role, UserProfile, Workspace, WorkspaceMember

InvitationStatus = Literal["pending", "accepted", "expired"]


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def invitation_status(inv: Invitation) -> InvitationStatus:
    if inv.accepted_at is not None:
        return "accepted"
    if inv.expires_at <= utcnow():
        return "expired"
    return "pending"


@dataclass(frozen=True)
class CreatedInvitation:
    invitation: Invitation
    token: str


async def create_invitation(
    session: AsyncSession,
    workspace: Workspace,
    *,
    inviter_id: str,
    inviter_role: Role,
    email: str,
    role: Role,
    ttl_hours: int,
) -> CreatedInvitation:
    email = email.strip().lower()
    if role == Role.owner:
        raise AppError("Invitations can't grant the owner role.", code="invalid_role")
    if role.rank > inviter_role.rank:
        raise Forbidden("You can't invite someone with a higher role than yours.")

    already_member = await session.scalar(
        select(WorkspaceMember.user_id)
        .join(UserProfile, UserProfile.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == workspace.id, UserProfile.email == email)
    )
    if already_member is not None:
        raise Conflict("This person is already a member of the workspace.", code="already_member")

    # Re-inviting replaces any pending invitation for the same email.
    await session.execute(
        delete(Invitation).where(
            Invitation.workspace_id == workspace.id,
            Invitation.email == email,
            Invitation.accepted_at.is_(None),
        )
    )
    token = secrets.token_urlsafe(32)
    invitation = Invitation(
        workspace_id=workspace.id,
        email=email,
        role=role,
        token_hash=hash_token(token),
        invited_by=inviter_id,
        expires_at=utcnow() + timedelta(hours=ttl_hours),
    )
    session.add(invitation)
    await session.flush()
    return CreatedInvitation(invitation=invitation, token=token)


async def list_pending_invitations(session: AsyncSession, workspace_id: uuid.UUID) -> list[Invitation]:
    rows = await session.scalars(
        select(Invitation)
        .where(
            Invitation.workspace_id == workspace_id,
            Invitation.accepted_at.is_(None),
            Invitation.expires_at > utcnow(),
        )
        .order_by(Invitation.created_at.desc())
    )
    return list(rows.all())


async def revoke_invitation(session: AsyncSession, workspace_id: uuid.UUID, invitation_id: uuid.UUID) -> None:
    result = await session.execute(
        delete(Invitation).where(
            Invitation.id == invitation_id,
            Invitation.workspace_id == workspace_id,
            Invitation.accepted_at.is_(None),
        )
    )
    if getattr(result, "rowcount", 0) == 0:
        raise NotFound("Invitation not found.")


async def get_by_token(session: AsyncSession, token: str, *, for_update: bool = False) -> Invitation:
    stmt = select(Invitation).where(Invitation.token_hash == hash_token(token))
    if for_update:
        stmt = stmt.with_for_update()
    invitation = await session.scalar(stmt)
    if invitation is None:
        raise NotFound("This invitation link is invalid.", code="invitation_not_found")
    return invitation


async def accept_invitation(
    session: AsyncSession, token: str, user: AuthUser, *, require_verified_email: bool = True
) -> Workspace:
    invitation = await get_by_token(session, token, for_update=True)
    status = invitation_status(invitation)
    if status == "accepted":
        if invitation.accepted_by == user.id:
            workspace = await session.get(Workspace, invitation.workspace_id)
            if workspace is not None:
                return workspace
        raise Conflict("This invitation has already been used.", code="invitation_used")
    if status == "expired":
        raise AppError(
            "This invitation has expired. Ask for a new one.", code="invitation_expired", status_code=410
        )
    if user.email.lower() != invitation.email:
        raise Forbidden(
            "This invitation was sent to a different email address. "
            f"Sign in as {invitation.email} to accept it.",
            code="invitation_email_mismatch",
        )
    if require_verified_email and not user.email_verified:
        raise Forbidden("Verify your email address before accepting invitations.", code="email_not_verified")

    existing = await session.get(WorkspaceMember, (invitation.workspace_id, user.id))
    if existing is None:
        session.add(
            WorkspaceMember(workspace_id=invitation.workspace_id, user_id=user.id, role=invitation.role)
        )
    invitation.accepted_at = utcnow()
    invitation.accepted_by = user.id
    await session.flush()
    workspace = await session.get(Workspace, invitation.workspace_id)
    if workspace is None:  # cascade-deleted concurrently
        raise NotFound("This workspace no longer exists.")
    return workspace


_BUTTON_STYLE = (
    "display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none"
)


def build_invitation_email(
    *, workspace_name: str, inviter_name: str, role: Role, accept_url: str, to: str
) -> OutgoingEmail:
    subject = f"{inviter_name} invited you to {workspace_name} on Elucen"
    text = (
        f'{inviter_name} invited you to join the workspace "{workspace_name}" on Elucen as {role.value}.\n\n'
        f"Accept the invitation: {accept_url}\n\n"
        "If you weren't expecting this, you can ignore this email."
    )
    e_ws, e_inviter, e_url = html.escape(workspace_name), html.escape(inviter_name), html.escape(accept_url)
    body = f"""<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px">
<h2 style="margin:0 0 12px">Join {e_ws} on Elucen</h2>
<p>{e_inviter} invited you to join <strong>{e_ws}</strong> as <strong>{role.value}</strong>.</p>
<p><a href="{e_url}" style="{_BUTTON_STYLE}">Accept invitation</a></p>
<p style="color:#666;font-size:13px">If you weren't expecting this, you can ignore this email.</p>
</div>"""
    return OutgoingEmail(to=to, subject=subject, text=text, html=body)
