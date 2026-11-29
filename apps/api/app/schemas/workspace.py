import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import EmailStr, Field, StringConstraints

from app.db.models import Plan, Role, Workspace
from app.schemas.common import ApiModel

WorkspaceName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Icon = Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)]
Slug = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=3, max_length=64, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$"
    ),
]
InvitableRole = Literal["admin", "editor", "viewer"]


class UserOut(ApiModel):
    id: str
    email: str
    name: str | None
    image: str | None


class MeOut(ApiModel):
    user: UserOut
    default_workspace_id: uuid.UUID


class WorkspaceCreate(ApiModel):
    name: WorkspaceName
    icon: Icon | None = None


class WorkspaceUpdate(ApiModel):
    name: WorkspaceName | None = None
    icon: Icon | None = None
    slug: Slug | None = None


class WorkspaceOut(ApiModel):
    id: uuid.UUID
    name: str
    slug: str
    icon: str | None
    plan: Plan
    owner_id: str
    created_at: datetime
    role: Role = Field(description="The current user's role in this workspace.")

    @classmethod
    def build(cls, workspace: Workspace, role: Role) -> "WorkspaceOut":
        return cls(
            id=workspace.id,
            name=workspace.name,
            slug=workspace.slug,
            icon=workspace.icon,
            plan=workspace.plan,
            owner_id=workspace.owner_id,
            created_at=workspace.created_at,
            role=role,
        )


class MemberOut(ApiModel):
    user_id: str
    email: str
    name: str | None
    image: str | None
    role: Role
    joined_at: datetime


class MemberUpdate(ApiModel):
    role: Role


class InvitationCreate(ApiModel):
    email: EmailStr
    role: InvitableRole = "editor"


class InvitationOut(ApiModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    email: str
    role: Role
    invited_by: str
    expires_at: datetime
    created_at: datetime


class InvitationPreview(ApiModel):
    workspace_id: uuid.UUID
    workspace_name: str
    workspace_icon: str | None
    email: str
    role: Role
    expires_at: datetime
    status: Literal["pending", "accepted", "expired"]
    email_matches: bool = Field(description="Whether the invited email matches the current user.")
