import uuid
from urllib.parse import quote

from fastapi import APIRouter, BackgroundTasks, status

from app.core.deps import AdminCtx, CurrentUser, EmailSenderDep, SessionDep, SettingsDep
from app.core.errors import NotFound
from app.db.models import Role, Workspace
from app.schemas.workspace import InvitationCreate, InvitationOut, InvitationPreview, WorkspaceOut
from app.services import invitations as svc
from app.services import plans
from app.services.users import sync_profile
from app.services.workspaces import get_membership

router = APIRouter(tags=["invitations"])


@router.post(
    "/workspaces/{workspace_id}/invitations",
    status_code=status.HTTP_201_CREATED,
    operation_id="createInvitation",
)
async def create_invitation(
    body: InvitationCreate,
    ctx: AdminCtx,
    session: SessionDep,
    settings: SettingsDep,
    email_sender: EmailSenderDep,
    background: BackgroundTasks,
) -> InvitationOut:
    await plans.require_seat(session, ctx.workspace)
    created = await svc.create_invitation(
        session,
        ctx.workspace,
        inviter_id=ctx.user.id,
        inviter_role=ctx.role,
        email=str(body.email),
        role=Role(body.role),
        ttl_hours=settings.invitation_ttl_hours,
    )
    await session.commit()
    accept_url = f"{settings.web_origin.rstrip('/')}/invite/{quote(created.token)}"
    background.add_task(
        email_sender.send,
        svc.build_invitation_email(
            workspace_name=ctx.workspace.name,
            inviter_name=ctx.user.name or ctx.user.email,
            role=created.invitation.role,
            accept_url=accept_url,
            to=created.invitation.email,
        ),
    )
    return InvitationOut.model_validate(created.invitation)


@router.get("/workspaces/{workspace_id}/invitations", operation_id="listInvitations")
async def list_invitations(ctx: AdminCtx, session: SessionDep) -> list[InvitationOut]:
    """Pending (not accepted, not expired) invitations."""
    rows = await svc.list_pending_invitations(session, ctx.workspace.id)
    return [InvitationOut.model_validate(r) for r in rows]


@router.delete(
    "/workspaces/{workspace_id}/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="revokeInvitation",
)
async def revoke_invitation(invitation_id: uuid.UUID, ctx: AdminCtx, session: SessionDep) -> None:
    await svc.revoke_invitation(session, ctx.workspace.id, invitation_id)
    await session.commit()


@router.get("/invitations/{token}", operation_id="getInvitation")
async def get_invitation(token: str, user: CurrentUser, session: SessionDep) -> InvitationPreview:
    """Preview an invitation from its link (shown on the accept page)."""
    inv = await svc.get_by_token(session, token)
    workspace = await session.get(Workspace, inv.workspace_id)
    if workspace is None:
        raise NotFound("This workspace no longer exists.")
    return InvitationPreview(
        workspace_id=workspace.id,
        workspace_name=workspace.name,
        workspace_icon=workspace.icon,
        email=inv.email,
        role=inv.role,
        expires_at=inv.expires_at,
        status=svc.invitation_status(inv),
        email_matches=inv.email == user.email.lower(),
    )


@router.post("/invitations/{token}/accept", operation_id="acceptInvitation")
async def accept_invitation(
    token: str, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> WorkspaceOut:
    await sync_profile(session, user)
    workspace = await svc.accept_invitation(
        session, token, user, require_verified_email=settings.require_email_verification
    )
    await session.commit()
    membership = await get_membership(session, workspace.id, user.id)
    if membership is None:  # removed concurrently
        raise NotFound("Workspace not found.")
    return WorkspaceOut.build(workspace, membership.role)
