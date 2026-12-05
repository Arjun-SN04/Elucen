"""Managing a workspace's API keys (admins)."""

import uuid

from fastapi import APIRouter, status

from app.core.deps import AdminCtx, SessionDep
from app.schemas.api_keys import ApiKeyCreate, ApiKeyCreated, ApiKeyOut
from app.services import api_keys as svc

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["api-keys"])


@router.get("/api-keys", operation_id="listApiKeys")
async def list_api_keys(ctx: AdminCtx, session: SessionDep) -> list[ApiKeyOut]:
    return [ApiKeyOut.model_validate(k) for k in await svc.list_keys(session, ctx.workspace.id)]


@router.post("/api-keys", status_code=status.HTTP_201_CREATED, operation_id="createApiKey")
async def create_api_key(body: ApiKeyCreate, ctx: AdminCtx, session: SessionDep) -> ApiKeyCreated:
    """Create a key. The response holds the full key, which isn't shown again. Requests made with
    it act as you, with your role in this workspace."""
    key, raw = await svc.create_key(session, ctx.workspace.id, ctx.user.id, body.name)
    await session.commit()
    return ApiKeyCreated(**ApiKeyOut.model_validate(key).model_dump(), key=raw)


@router.delete("/api-keys/{key_id}", operation_id="revokeApiKey")
async def revoke_api_key(key_id: uuid.UUID, ctx: AdminCtx, session: SessionDep) -> ApiKeyOut:
    key = await svc.revoke_key(session, ctx.workspace.id, key_id)
    await session.commit()
    return ApiKeyOut.model_validate(key)
