"""Pages shared by public link. No sign-in: the unguessable token in the link is the access."""

import copy
from typing import Any

from fastapi import APIRouter, Request

from app.core.deps import RateLimiterDep, SessionDep, StorageDep
from app.core.ratelimit import enforce
from app.db.models import Workspace
from app.schemas.page import PublicPageOut
from app.services import pages as svc
from app.storage.s3 import ObjectStorage

router = APIRouter(prefix="/public", tags=["public"])

PUBLIC_REQUESTS_PER_MINUTE = 60


async def _with_image_urls(doc: dict[str, Any], storage: ObjectStorage, asset_prefix: str) -> dict[str, Any]:
    """A copy of the document whose images carry short-lived URLs (`src`)."""
    out = copy.deepcopy(doc)

    async def walk(node: dict[str, Any]) -> None:
        attrs = node.get("attrs")
        if node.get("type") == "image" and isinstance(attrs, dict):
            key = attrs.get("assetKey")
            if isinstance(key, str) and key.startswith(asset_prefix) and ".." not in key:
                attrs["src"] = await storage.presigned_get(key)
            attrs.pop("assetKey", None)
        for child in node.get("content") or []:
            if isinstance(child, dict):
                await walk(child)

    await walk(out)
    return out


@router.get("/pages/{token}", operation_id="getPublicPage")
async def get_public_page(
    token: str, request: Request, session: SessionDep, storage: StorageDep, limiter: RateLimiterDep
) -> PublicPageOut:
    client = request.client.host if request.client else "unknown"
    await enforce(limiter, f"public:{client}", limit=PUBLIC_REQUESTS_PER_MINUTE)
    page, doc = await svc.get_public_page(session, token[:64])
    workspace = await session.get(Workspace, page.workspace_id)
    prefix = f"workspaces/{page.workspace_id}/page-assets/"
    cover, cover_url = page.cover, None
    if cover and cover.startswith("asset:"):
        key = cover.removeprefix("asset:")
        cover = None
        if key.startswith(prefix) and ".." not in key:
            cover_url = await storage.presigned_get(key)
    return PublicPageOut(
        title=page.title,
        icon=page.icon,
        cover=cover,
        cover_url=cover_url,
        doc=await _with_image_urls(doc, storage, prefix),
        updated_at=page.updated_at,
        workspace_name=workspace.name if workspace else "",
    )
