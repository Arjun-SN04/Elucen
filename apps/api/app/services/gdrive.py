"""Import files from Google Drive.

The browser runs Google's Picker with the `drive.file` scope, so Google only lets us read
the files the user picked. It sends the file ids with a short-lived access token; we fetch
each file right away, store it like an upload and queue it. The token is used for these
requests only and never stored.

Google Docs, Sheets and Slides are exported to Word, Excel and PowerPoint; other files are
downloaded as they are and must be a type we can read.
"""

import json
import re
from dataclasses import dataclass
from pathlib import PurePath

import httpx
import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.base import uuid7
from app.db.models import Source, SourceType, Workspace
from app.services.sources import (
    _EXTENSION_MIME,
    _FILE_TYPES,
    CANONICAL_MIME,
    MAX_MEDIA_BYTES,
    UnsupportedFile,
    _safe_filename,
    _upload_prefix,
    file_type_for,
    register_file,
)
from app.storage.s3 import ObjectStorage

log = structlog.get_logger(__name__)

DRIVE_API = "https://www.googleapis.com/drive/v3"
FILE_ID = re.compile(r"^[A-Za-z0-9_-]{10,200}$")
# Google's own formats, exported to a file type we parse.
_EXPORTS: dict[str, tuple[str, str]] = {
    "application/vnd.google-apps.document": (".docx", CANONICAL_MIME[SourceType.docx]),
    "application/vnd.google-apps.spreadsheet": (".xlsx", CANONICAL_MIME[SourceType.xlsx]),
    "application/vnd.google-apps.presentation": (".pptx", CANONICAL_MIME[SourceType.pptx]),
}
# A file's MIME type -> extension, for Drive files whose names have none.
_EXTENSION_FOR_MIME = {
    mime: ext
    for ext, (_, mimes) in reversed(list(_FILE_TYPES.items()))
    for mime in mimes
    if mime != "text/plain"
} | {"text/plain": ".txt"}


class DriveError(AppError):
    code = "google_drive_error"


class DriveAuthExpired(DriveError):
    status_code = 401
    code = "google_drive_auth"


@dataclass(frozen=True)
class DriveFailure:
    file_id: str
    name: str | None
    error: str


def drive_filename(name: str, mime_type: str) -> str:
    """A filename with an extension we understand, or UnsupportedFile."""
    if mime_type in _EXPORTS:
        return f"{name}{_EXPORTS[mime_type][0]}"
    if mime_type.startswith("application/vnd.google-apps."):
        raise UnsupportedFile(
            "Only Google Docs, Sheets and Slides can be imported from Google's own formats."
        )
    if PurePath(name).suffix.lower() in _FILE_TYPES:
        return name
    ext = _EXTENSION_FOR_MIME.get(mime_type)
    if ext is None:
        file_type_for(name)  # raises with the list of supported files
        raise AssertionError  # pragma: no cover
    return f"{name}{ext}"


async def _get(client: httpx.AsyncClient, url: str, token: str, *, limit: int, **params: str) -> bytes:
    """GET a Drive URL, refusing bodies over `limit` bytes without reading them whole."""
    headers = {"Authorization": f"Bearer {token}"}
    async with client.stream("GET", url, headers=headers, params=params) as resp:
        if resp.status_code == 401:
            raise DriveAuthExpired("Google sign-in expired. Pick the files again.")
        if resp.status_code in (403, 404):
            raise DriveError("This file couldn't be opened. Check that you still have access to it.")
        if resp.status_code >= 400:
            await resp.aread()
            if b"exportSizeLimitExceeded" in resp.content:
                raise DriveError("Google won't export a file this large. Download it and upload it instead.")
            raise DriveError("Google Drive didn't send this file. Try again.")
        chunks: list[bytes] = []
        total = 0
        async for chunk in resp.aiter_bytes():
            total += len(chunk)
            if total > limit:
                raise DriveError(f"This file is larger than the {limit // (1024 * 1024)} MB limit.")
            chunks.append(chunk)
        return b"".join(chunks)


async def import_files(
    session: AsyncSession,
    storage: ObjectStorage,
    client: httpx.AsyncClient,
    workspace: Workspace,
    user_id: str,
    *,
    access_token: str,
    file_ids: list[str],
    max_bytes: int,
) -> tuple[list[Source], list[DriveFailure]]:
    """Fetch the picked files and register each as a source. One file failing doesn't stop the
    rest; an expired token does (every later file would fail the same way)."""
    created: list[Source] = []
    failed: list[DriveFailure] = []
    for file_id in dict.fromkeys(file_ids):  # once each, in order
        name: str | None = None
        try:
            if not FILE_ID.match(file_id):
                raise DriveError("This isn't a Google Drive file id.")
            raw = await _get(
                client,
                f"{DRIVE_API}/files/{file_id}",
                access_token,
                limit=64 * 1024,
                fields="id,name,mimeType",
                supportsAllDrives="true",
            )
            meta = json.loads(raw)
            name = str(meta.get("name") or "Untitled")[:300]
            mime_type = str(meta.get("mimeType") or "")
            filename = drive_filename(name, mime_type)
            source_type = file_type_for(filename)
            limit = min(max_bytes, MAX_MEDIA_BYTES) if source_type.is_media else max_bytes
            if mime_type in _EXPORTS:
                data = await _get(
                    client,
                    f"{DRIVE_API}/files/{file_id}/export",
                    access_token,
                    limit=limit,
                    mimeType=_EXPORTS[mime_type][1],
                )
            else:
                data = await _get(
                    client,
                    f"{DRIVE_API}/files/{file_id}",
                    access_token,
                    limit=limit,
                    alt="media",
                    supportsAllDrives="true",
                )
            if not data:
                raise UnsupportedFile("This file is empty.")
            key = f"{_upload_prefix(workspace.id)}{uuid7()}/{_safe_filename(filename)}"
            content_type = (
                _EXTENSION_MIME.get(PurePath(filename).suffix.lower()) or CANONICAL_MIME[source_type]
            )
            await storage.put(key, data, content_type=content_type)
            source = await register_file(
                session,
                storage,
                workspace,
                user_id,
                storage_key=key,
                filename=filename,
                title=None,
                max_bytes=max_bytes,
            )
            source.metadata_ = {**source.metadata_, "origin": "google_drive", "drive_file_id": file_id}
            created.append(source)
        except DriveAuthExpired as exc:
            if not created:
                raise
            # Keep what was imported; the rest would fail the same way.
            remaining = list(dict.fromkeys(file_ids))
            for rest in remaining[remaining.index(file_id) :]:
                failed.append(
                    DriveFailure(file_id=rest, name=name if rest == file_id else None, error=str(exc))
                )
            break
        except AppError as exc:
            failed.append(DriveFailure(file_id=file_id, name=name, error=str(exc)))
        except (httpx.HTTPError, ValueError):
            log.warning("google_drive_fetch_failed", file_id=file_id, exc_info=True)
            failed.append(
                DriveFailure(file_id=file_id, name=name, error="Google Drive didn't respond. Try again.")
            )
    return created, failed


def new_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=10.0), follow_redirects=True)
