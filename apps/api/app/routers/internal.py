"""Endpoints for the collaboration server (apps/collab), not for browsers.

The collab server authenticates with the shared COLLAB_SECRET; users' own JWTs are passed
through to `authorize` so access rules stay here, in one place."""

import base64
import binascii
import hmac
import json
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header
from pydantic import Field

from app.core.deps import JobQueueDep, SessionDep, SettingsDep, get_verifier
from app.core.errors import AppError, NotAuthenticated, NotFound
from app.core.security import JWKSVerifier
from app.db.models import Page, PageContent, Role
from app.routers.databases import enqueue_refresh
from app.routers.pages import INDEX_DELAY_SECONDS
from app.schemas.common import ApiModel
from app.services import db_ai
from app.services import pages as pages_svc
from app.services.page_access import is_visible
from app.services.users import sync_profile
from app.services.workspaces import get_membership

router = APIRouter(prefix="/internal/collab", tags=["internal"], include_in_schema=False)

MAX_YJS_BYTES = 10 * 1024 * 1024


async def collab_only(settings: SettingsDep, x_collab_secret: Annotated[str, Header()] = "") -> None:
    if not settings.collab_secret:
        raise NotFound("Not found.")
    if not hmac.compare_digest(x_collab_secret.encode(), settings.collab_secret.encode()):
        raise NotAuthenticated("Invalid collab secret.")


CollabOnly = Depends(collab_only)


class AuthorizeIn(ApiModel):
    token: str = Field(max_length=8192)
    page_id: uuid.UUID


class CollabUser(ApiModel):
    id: str
    name: str | None
    email: str
    image: str | None


class AuthorizeOut(ApiModel):
    page_id: uuid.UUID
    workspace_id: uuid.UUID
    read_only: bool
    user: CollabUser


class StateOut(ApiModel):
    # Base64 Yjs update, or null when the page has no collaborative state yet (start from `doc`).
    yjs_state: str | None
    doc: dict[str, Any]


class StateIn(ApiModel):
    yjs_state: str
    doc: dict[str, Any]
    # The member whose edits are being saved (the last to change the document).
    user_id: str = Field(max_length=200)


async def _page(session: SessionDep, page_id: uuid.UUID) -> Page:
    page = await session.get(Page, page_id)
    if page is None:
        raise NotFound("Page not found.")
    return page


@router.post("/authorize", dependencies=[CollabOnly])
async def authorize(
    body: AuthorizeIn,
    session: SessionDep,
    verifier: Annotated[JWKSVerifier, Depends(get_verifier)],
) -> AuthorizeOut:
    """May this user open this page, and edit it? Viewers and pages in the trash are read-only."""
    user = await verifier.verify(body.token)
    page = await _page(session, body.page_id)
    membership = await get_membership(session, page.workspace_id, user.id)
    if membership is None or not await is_visible(session, page, user.id):
        raise NotFound("Page not found.")
    await sync_profile(session, user)
    await session.commit()
    can_edit = membership.role.at_least(Role.editor) and page.archived_at is None
    return AuthorizeOut(
        page_id=page.id,
        workspace_id=page.workspace_id,
        read_only=not can_edit,
        user=CollabUser(id=user.id, name=user.name, email=user.email, image=user.image),
    )


@router.get("/pages/{page_id}/state", dependencies=[CollabOnly])
async def load_state(page_id: uuid.UUID, session: SessionDep) -> StateOut:
    page = await _page(session, page_id)
    content = await session.get(PageContent, page.id)
    state = content.yjs_state if content else None
    doc = content.doc_json if content and content.doc_json else pages_svc.EMPTY_DOC
    return StateOut(yjs_state=base64.b64encode(state).decode() if state else None, doc=doc)


@router.put("/pages/{page_id}/state", status_code=204, dependencies=[CollabOnly])
async def save_state(page_id: uuid.UUID, body: StateIn, session: SessionDep, jobs: JobQueueDep) -> None:
    """Save the collaborative document and its JSON (versions, backlinks and indexing as usual)."""
    page = await _page(session, page_id)
    if page.archived_at is not None:
        raise AppError("The page is in the trash.", code="page_archived")
    try:
        state = base64.b64decode(body.yjs_state, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise AppError("Invalid Yjs state.", code="invalid_state") from exc
    if len(state) > MAX_YJS_BYTES or len(json.dumps(body.doc)) > pages_svc.MAX_DOC_BYTES:
        raise AppError("The document is too large.", code="document_too_large")
    content = await session.get(PageContent, page.id)
    if content is not None and content.doc_json == body.doc and content.yjs_state == state:
        return
    await pages_svc.save_content(session, page, body.user_id, body.doc, yjs_state=state)
    source = await pages_svc.queue_index(session, page)
    targets = await db_ai.refresh_targets(session, page)
    await session.commit()
    if source is not None:
        jobs.enqueue_ingest(source.id, delay_seconds=INDEX_DELAY_SECONDS)
    enqueue_refresh(jobs, targets, page.id)
