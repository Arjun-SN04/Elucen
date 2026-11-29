import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Enum, ForeignKey, Index, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPrimaryKey, utcnow


class Plan(enum.StrEnum):
    free = "free"
    pro = "pro"
    team = "team"


class Role(enum.StrEnum):
    owner = "owner"
    admin = "admin"
    editor = "editor"
    viewer = "viewer"

    @property
    def rank(self) -> int:
        return _ROLE_RANK[self]

    def at_least(self, other: "Role") -> bool:
        return self.rank >= other.rank


_ROLE_RANK = {Role.viewer: 0, Role.editor: 1, Role.admin: 2, Role.owner: 3}


def _pg_enum(enum_cls: type[enum.StrEnum], name: str) -> Enum:
    return Enum(enum_cls, name=name, values_callable=lambda e: [m.value for m in e])


class UserProfile(Base):
    """Read-model of users, mirrored from JWT claims so members can be listed
    with names/emails. Better Auth owns the real `user` table."""

    __tablename__ = "user_profiles"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    email: Mapped[str] = mapped_column(Text, index=True)
    name: Mapped[str | None] = mapped_column(Text)
    image: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now(), onupdate=utcnow)


class Workspace(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "workspaces"

    name: Mapped[str] = mapped_column(String(100))
    slug: Mapped[str] = mapped_column(String(64), unique=True)
    icon: Mapped[str | None] = mapped_column(String(64))
    owner_id: Mapped[str] = mapped_column(Text, index=True)
    plan: Mapped[Plan] = mapped_column(
        _pg_enum(Plan, "workspace_plan"), default=Plan.free, server_default=Plan.free.value
    )
    description: Mapped[str | None] = mapped_column(Text)
    # Questions suggested to members on the workspace home and in new chats.
    starter_questions: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    # Answer defaults (see app.schemas.workspace.AnswerSettings).
    answer_settings: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")

    members: Mapped[list["WorkspaceMember"]] = relationship(
        back_populates="workspace", cascade="all, delete-orphan", passive_deletes=True
    )


class WorkspaceMember(Timestamps, Base):
    __tablename__ = "workspace_members"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(Text, primary_key=True)
    role: Mapped[Role] = mapped_column(_pg_enum(Role, "workspace_role"))
    joined_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())

    workspace: Mapped[Workspace] = relationship(back_populates="members")

    __table_args__ = (Index("ix_workspace_members_user_id", "user_id"),)


class Invitation(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "invitations"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), index=True
    )
    email: Mapped[str] = mapped_column(Text)
    role: Mapped[Role] = mapped_column(_pg_enum(Role, "workspace_role"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    invited_by: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime]
    accepted_at: Mapped[datetime | None]
    accepted_by: Mapped[str | None] = mapped_column(Text)

    workspace: Mapped[Workspace] = relationship()

    __table_args__ = (
        # At most one pending invitation per (workspace, email).
        Index(
            "uq_invitations_pending_email",
            "workspace_id",
            "email",
            unique=True,
            postgresql_where=text("accepted_at IS NULL"),
        ),
    )
