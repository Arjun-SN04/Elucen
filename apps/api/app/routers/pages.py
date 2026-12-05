import re
import uuid
from typing import Literal

from fastapi import APIRouter, status

from app.core.deps import EditorCtx, JobQueueDep, SessionDep, StorageDep, ViewerCtx
from app.core.errors import NotFound
from app.db.base import uuid7
from app.routers.databases import enqueue_refresh
from app.schemas.page import (
    AssetUploadIn,
    AssetUploadOut,
    AssetUrlOut,
    FavoriteOut,
    PageContentIn,
    PageContentOut,
    PageCreate,
    PageDetailOut,
    PageMove,
    PageOut,
    PageRef,
    PageSharingIn,
    PageSharingOut,
    PageUpdate,
    PageVersionDetail,
    PageVersionOut,
)
from app.services import db_ai
from app.services import pages as svc

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["pages"])

# Re-index a page this long after a save, so a burst of typing costs one indexing run.
INDEX_DELAY_SECONDS = 20


def _detail(d: svc.PageDetail) -> PageDetailOut:
    return PageDetailOut(
        **PageOut.build(d.page).model_dump(),
        share_token=d.page.share_token,
        doc=d.doc,
        content_updated_at=d.content_updated_at,
        ancestors=[PageRef.build(p) for p in d.ancestors],
        backlinks=[PageRef.build(p) for p in d.backlinks],
    )


@router.get("/pages", operation_id="listPages")
async def list_pages(ctx: ViewerCtx, session: SessionDep) -> list[PageOut]:
    """Every page outside the trash, ordered for building the sidebar tree."""
    return [PageOut.build(p) for p in await svc.list_pages(session, ctx.workspace.id, ctx.user.id)]


@router.post("/pages", status_code=status.HTTP_201_CREATED, operation_id="createPage")
async def create_page(
    body: PageCreate, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep
) -> PageDetailOut:
    page = await svc.create_page(
        session,
        ctx.workspace.id,
        ctx.user.id,
        parent_id=body.parent_id,
        title=body.title,
        icon=body.icon,
        doc=body.doc,
    )
    source = await svc.queue_index(session, page) if body.doc else None
    detail = await svc.get_detail(session, page, ctx.user.id)
    await session.commit()
    if source is not None:
        jobs.enqueue_ingest(source.id, delay_seconds=INDEX_DELAY_SECONDS)
    return _detail(detail)


@router.get("/pages/trash", operation_id="listTrashedPages")
async def list_trash(ctx: ViewerCtx, session: SessionDep) -> list[PageOut]:
    return [PageOut.build(p) for p in await svc.list_trash(session, ctx.workspace.id, ctx.user.id)]


@router.get("/pages/{page_id}", operation_id="getPage")
async def get_page(page_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> PageDetailOut:
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id, archived=True)
    return _detail(await svc.get_detail(session, page, ctx.user.id))


@router.patch("/pages/{page_id}", operation_id="updatePage")
async def update_page(
    page_id: uuid.UUID, body: PageUpdate, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep
) -> PageOut:
    """Change the title, icon or cover (send null to remove the icon or cover)."""
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    renamed = body.title is not None and body.title != page.title
    await svc.update_page(
        session,
        page,
        ctx.user.id,
        title=body.title,
        icon=body.icon or None,
        cover=body.cover or None,
        clear_icon="icon" in body.model_fields_set and not body.icon,
        clear_cover="cover" in body.model_fields_set and not body.cover,
    )
    source = await svc.queue_index(session, page) if renamed else None
    targets = await db_ai.refresh_targets(session, page) if renamed else []
    await session.commit()
    if source is not None:
        jobs.enqueue_ingest(source.id, delay_seconds=INDEX_DELAY_SECONDS)
    enqueue_refresh(jobs, targets, page.id)
    return PageOut.build(page)


@router.put("/pages/{page_id}/content", operation_id="savePageContent")
async def save_content(
    page_id: uuid.UUID, body: PageContentIn, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep
) -> PageContentOut:
    """Save the page body (the editor autosaves through this)."""
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    content = await svc.save_content(session, page, ctx.user.id, body.doc)
    source = await svc.queue_index(session, page)
    targets = await db_ai.refresh_targets(session, page)
    await session.commit()
    if source is not None:
        jobs.enqueue_ingest(source.id, delay_seconds=INDEX_DELAY_SECONDS)
    enqueue_refresh(jobs, targets, page.id)
    return PageContentOut(content_updated_at=content.updated_at)


@router.put("/pages/{page_id}/sharing", operation_id="setPageSharing")
async def set_sharing(
    page_id: uuid.UUID, body: PageSharingIn, ctx: EditorCtx, session: SessionDep
) -> PageSharingOut:
    """Private (only you), workspace (every member) or public (anyone with the link, read-only)."""
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    await svc.set_visibility(session, page, ctx.user.id, body.visibility)
    await session.commit()
    return PageSharingOut.build(page)


@router.post("/pages/{page_id}/sharing/rotate", operation_id="rotatePageShareLink")
async def rotate_share_link(page_id: uuid.UUID, ctx: EditorCtx, session: SessionDep) -> PageSharingOut:
    """Replace the public link; the old one stops working."""
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    await svc.rotate_share_link(session, page)
    await session.commit()
    return PageSharingOut.build(page)


@router.post("/pages/{page_id}/move", operation_id="movePage")
async def move_page(page_id: uuid.UUID, body: PageMove, ctx: EditorCtx, session: SessionDep) -> PageOut:
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    await svc.move_page(
        session,
        page,
        viewer_id=ctx.user.id,
        parent_id=body.parent_id,
        before_id=body.before_id,
        after_id=body.after_id,
    )
    await session.commit()
    return PageOut.build(page)


@router.delete("/pages/{page_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="trashPage")
async def trash_page(page_id: uuid.UUID, ctx: EditorCtx, session: SessionDep) -> None:
    """Move the page and its sub-pages to the trash."""
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    await svc.archive_page(session, page)
    await session.commit()


@router.post("/pages/{page_id}/restore", operation_id="restorePage")
async def restore_page(page_id: uuid.UUID, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep) -> PageOut:
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id, archived=True)
    restored = await svc.restore_page(session, page)
    sources = []
    for pid in restored:
        sources.append(
            await svc.queue_index(
                session, await svc.get_page(session, ctx.workspace.id, pid, viewer_id=ctx.user.id)
            )
        )
    await session.commit()
    for source in sources:
        if source is not None:
            jobs.enqueue_ingest(source.id)
    return PageOut.build(page)


@router.delete(
    "/pages/{page_id}/forever", status_code=status.HTTP_204_NO_CONTENT, operation_id="deletePageForever"
)
async def delete_forever(page_id: uuid.UUID, ctx: EditorCtx, session: SessionDep) -> None:
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id, archived=True)
    await svc.delete_forever(session, page)
    await session.commit()


@router.get("/pages/{page_id}/versions", operation_id="listPageVersions")
async def list_versions(page_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> list[PageVersionOut]:
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id, archived=True)
    return [PageVersionOut.build(v) for v in await svc.list_versions(session, page)]


@router.post("/pages/{page_id}/versions", status_code=status.HTTP_201_CREATED, operation_id="savePageVersion")
async def save_version(
    page_id: uuid.UUID,
    ctx: EditorCtx,
    session: SessionDep,
    reason: Literal["manual", "ai_edit"] = "manual",
) -> PageVersionOut:
    """Keep the current state as a version: on request, or (`ai_edit`) just before AI output is
    inserted into the page."""
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    version = await svc.save_version(session, page, ctx.user.id, reason)
    await session.commit()
    return PageVersionOut.build(version)


@router.get("/pages/{page_id}/versions/{version_id}", operation_id="getPageVersion")
async def get_version(
    page_id: uuid.UUID, version_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep
) -> PageVersionDetail:
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id, archived=True)
    return PageVersionDetail.model_validate(await svc.get_version(session, page, version_id))


@router.post("/pages/{page_id}/versions/{version_id}/restore", operation_id="restorePageVersion")
async def restore_version(
    page_id: uuid.UUID, version_id: uuid.UUID, ctx: EditorCtx, session: SessionDep, jobs: JobQueueDep
) -> PageDetailOut:
    page = await svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    version = await svc.get_version(session, page, version_id)
    await svc.restore_version(session, page, ctx.user.id, version)
    source = await svc.queue_index(session, page)
    detail = await svc.get_detail(session, page, ctx.user.id)
    await session.commit()
    if source is not None:
        jobs.enqueue_ingest(source.id)
    return _detail(detail)


# ---------------------------------------------------------------------------- favorites


@router.get("/favorites", operation_id="listFavorites")
async def list_favorites(ctx: ViewerCtx, session: SessionDep) -> list[FavoriteOut]:
    """The caller's pinned pages and sources."""
    return [FavoriteOut.build(f) for f in await svc.list_favorites(session, ctx.workspace.id, ctx.user.id)]


@router.put(
    "/favorites/{target_type}/{target_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="addFavorite"
)
async def add_favorite(
    target_type: Literal["page", "source"], target_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep
) -> None:
    await svc.set_favorite(session, ctx.workspace.id, ctx.user.id, target_type, target_id, True)
    await session.commit()


@router.delete(
    "/favorites/{target_type}/{target_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="removeFavorite",
)
async def remove_favorite(
    target_type: Literal["page", "source"], target_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep
) -> None:
    await svc.set_favorite(session, ctx.workspace.id, ctx.user.id, target_type, target_id, False)
    await session.commit()


# ---------------------------------------------------------------------------- images


_SAFE = re.compile(r"[^A-Za-z0-9._-]+")


@router.post("/page-assets/upload-url", operation_id="createPageAssetUploadUrl")
async def asset_upload_url(body: AssetUploadIn, ctx: EditorCtx, storage: StorageDep) -> AssetUploadOut:
    """A presigned upload for an image used in a page (or as its cover)."""
    name = _SAFE.sub("-", body.filename)[-80:] or "image"
    key = f"workspaces/{ctx.workspace.id}/page-assets/{uuid7()}/{name}"
    url = await storage.presigned_put(key, content_type=body.content_type, content_length=body.size_bytes)
    return AssetUploadOut(upload_url=url, key=key)


@router.get("/page-assets/url", operation_id="getPageAssetUrl")
async def asset_url(key: str, ctx: ViewerCtx, storage: StorageDep) -> AssetUrlOut:
    """A short-lived URL for showing a page image."""
    if not key.startswith(f"workspaces/{ctx.workspace.id}/page-assets/") or ".." in key:
        raise NotFound("Image not found.")
    return AssetUrlOut(url=await storage.presigned_get(key))
