"""FastAPI dependencies: DB session, current user and workspace-scoped access.

Tenant isolation: every workspace-scoped route depends on `require_role(...)`,
which resolves the caller's membership for the `{workspace_id}` path parameter.
Non-members get 404 (not 403) so workspace ids don't leak.
"""

import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Path, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import tracing
from app.core.config import Settings
from app.core.email import EmailSender
from app.core.errors import Forbidden, NotAuthenticated, NotFound
from app.core.events import EventBus
from app.core.jobs import JobQueue
from app.core.ratelimit import RateLimiter
from app.core.security import AuthUser, JWKSVerifier
from app.db.models import Role, Workspace
from app.llm.services import AIServices
from app.services.billing import BillingGateway
from app.services.workspaces import get_membership
from app.storage.s3 import ObjectStorage

_bearer = HTTPBearer(auto_error=False, description="Better Auth JWT")


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    async with request.app.state.sessionmaker() as session:
        yield session


def get_verifier(request: Request) -> JWKSVerifier:
    verifier: JWKSVerifier = request.app.state.jwks_verifier
    return verifier


def get_app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_email_sender(request: Request) -> EmailSender:
    sender: EmailSender = request.app.state.email_sender
    return sender


SessionDep = Annotated[AsyncSession, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_app_settings)]
EmailSenderDep = Annotated[EmailSender, Depends(get_email_sender)]


async def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    verifier: Annotated[JWKSVerifier, Depends(get_verifier)],
) -> AuthUser:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise NotAuthenticated("Missing bearer token.")
    return await verifier.verify(credentials.credentials)


CurrentUser = Annotated[AuthUser, Depends(current_user)]


@dataclass(frozen=True)
class WorkspaceContext:
    user: AuthUser
    workspace: Workspace
    role: Role


def require_role(minimum: Role) -> Callable[..., Awaitable[WorkspaceContext]]:
    async def dependency(
        workspace_id: Annotated[uuid.UUID, Path()],
        user: CurrentUser,
        session: SessionDep,
        request: Request,
    ) -> WorkspaceContext:
        membership = await get_membership(session, workspace_id, user.id)
        # End the read transaction now so the connection goes back to the pool; otherwise a
        # streaming response would keep it idle in a transaction for the whole stream.
        await session.commit()
        if membership is None:
            raise NotFound("Workspace not found.")
        if not membership.role.at_least(minimum):
            raise Forbidden(f"This action requires the {minimum.value} role or higher.")
        # AI calls made for this request are traced under the route's name.
        tracing.bind(feature=route_name(request), workspace_id=workspace_id, user_id=user.id)
        return WorkspaceContext(user=user, workspace=membership.workspace, role=membership.role)

    return dependency


def route_name(request: Request) -> str:
    route = request.scope.get("route")
    return str(getattr(route, "operation_id", None) or getattr(route, "name", None) or request.url.path)


ViewerCtx = Annotated[WorkspaceContext, Depends(require_role(Role.viewer))]
EditorCtx = Annotated[WorkspaceContext, Depends(require_role(Role.editor))]
AdminCtx = Annotated[WorkspaceContext, Depends(require_role(Role.admin))]
OwnerCtx = Annotated[WorkspaceContext, Depends(require_role(Role.owner))]


def get_storage(request: Request) -> ObjectStorage:
    storage: ObjectStorage = request.app.state.storage
    return storage


def get_job_queue(request: Request) -> JobQueue:
    queue: JobQueue = request.app.state.job_queue
    return queue


def get_event_bus(request: Request) -> EventBus:
    bus: EventBus = request.app.state.event_bus
    return bus


def get_ai(request: Request) -> AIServices:
    ai: AIServices = request.app.state.ai
    return ai


def get_rate_limiter(request: Request) -> RateLimiter:
    limiter: RateLimiter = request.app.state.rate_limiter
    return limiter


def get_billing(request: Request) -> BillingGateway | None:
    gateway: BillingGateway | None = getattr(request.app.state, "billing", None)
    return gateway


def get_sessionmaker(request: Request) -> async_sessionmaker[AsyncSession]:
    maker: async_sessionmaker[AsyncSession] = request.app.state.sessionmaker
    return maker


StorageDep = Annotated[ObjectStorage, Depends(get_storage)]
JobQueueDep = Annotated[JobQueue, Depends(get_job_queue)]
EventBusDep = Annotated[EventBus, Depends(get_event_bus)]
AIDep = Annotated[AIServices, Depends(get_ai)]
RateLimiterDep = Annotated[RateLimiter, Depends(get_rate_limiter)]
BillingDep = Annotated[BillingGateway | None, Depends(get_billing)]
SessionmakerDep = Annotated[async_sessionmaker[AsyncSession], Depends(get_sessionmaker)]


async def require_ai_budget(ctx: ViewerCtx, sessionmaker: SessionmakerDep) -> None:
    """Refuse AI work once the workspace has used its monthly AI tokens (after the role check).
    Uses its own short session, so streaming endpoints don't hold a connection."""
    from app.services.plans import require_ai_tokens

    async with sessionmaker() as session:
        await require_ai_tokens(session, ctx.workspace)


# Add to a route's `dependencies` for endpoints that call chat models.
AIBudget = Depends(require_ai_budget)
