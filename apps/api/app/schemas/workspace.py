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
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
StarterQuestion = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class AnswerSettings(ApiModel):
    """Workspace defaults for how answers are written."""

    length: Literal["brief", "balanced", "detailed"] = "balanced"
    # "auto" answers in the language of the question.
    language: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] = "auto"
    allow_web_search: bool = Field(
        default=True, description="Whether members may turn on web search in chat."
    )

    @classmethod
    def of(cls, workspace: Workspace) -> "AnswerSettings":
        try:
            return cls.model_validate(workspace.answer_settings or {})
        except ValueError:
            return cls()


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
    description: Description | None = None
    starter_questions: Annotated[list[StarterQuestion], Field(max_length=5)] | None = None
    answer_settings: AnswerSettings | None = None


class WorkspaceOut(ApiModel):
    id: uuid.UUID
    name: str
    slug: str
    icon: str | None
    plan: Plan
    owner_id: str
    created_at: datetime
    role: Role = Field(description="The current user's role in this workspace.")
    description: str | None = None
    starter_questions: list[str] = Field(default_factory=list)
    answer_settings: AnswerSettings = Field(default_factory=AnswerSettings)
    web_search_available: bool = Field(
        default=False, description="Whether this server has a web search provider configured."
    )

    @classmethod
    def build(cls, workspace: Workspace, role: Role, *, web_search_available: bool = False) -> "WorkspaceOut":
        return cls(
            id=workspace.id,
            name=workspace.name,
            slug=workspace.slug,
            icon=workspace.icon,
            plan=workspace.plan,
            owner_id=workspace.owner_id,
            created_at=workspace.created_at,
            role=role,
            description=workspace.description,
            starter_questions=list(workspace.starter_questions or []),
            answer_settings=AnswerSettings.of(workspace),
            web_search_available=web_search_available,
        )


class WorkspaceUsage(ApiModel):
    sources: int
    sources_ready: int
    passages: int
    storage_bytes: int
    conversations: int
    members: int
    answers_this_month: int
    tokens_this_month: int


class OwnershipTransfer(ApiModel):
    user_id: str = Field(min_length=1, max_length=200)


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
