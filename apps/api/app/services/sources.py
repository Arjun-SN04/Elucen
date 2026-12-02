"""Sources: upload URLs, registration, listing, retry and deletion.

Files are uploaded straight from the browser to object storage with a presigned PUT; the
API then registers them and enqueues ingestion. Content checks (magic bytes, duplicates)
happen in the ingestion task, which has the bytes.
"""

import re
import uuid
from dataclasses import dataclass
from pathlib import PurePath

from sqlalchemy import delete, func, select, true, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, Conflict, NotFound
from app.db.base import utcnow, uuid7
from app.db.models import Chunk, Source, SourceStatus, SourceType, Workspace
from app.llm.client import ChatModel
from app.rag.parsing.youtube import is_youtube_url
from app.services.ingestion import EXCERPT_CHARS, write_summary
from app.services.pagination import DEFAULT_LIMIT, decode_cursor, encode_cursor
from app.storage.s3 import ObjectStorage

# Extension -> (type, content types browsers commonly send for it).
_FILE_TYPES: dict[str, tuple[SourceType, set[str]]] = {
    ".pdf": (SourceType.pdf, {"application/pdf"}),
    ".docx": (
        SourceType.docx,
        {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
    ),
    ".txt": (SourceType.txt, {"text/plain"}),
    ".md": (SourceType.md, {"text/markdown", "text/x-markdown", "text/plain"}),
    ".markdown": (SourceType.md, {"text/markdown", "text/x-markdown", "text/plain"}),
    ".pptx": (SourceType.pptx, {"application/vnd.openxmlformats-officedocument.presentationml.presentation"}),
    ".xlsx": (SourceType.xlsx, {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),
    ".csv": (SourceType.csv, {"text/csv", "text/plain", "application/vnd.ms-excel"}),
    ".epub": (SourceType.epub, {"application/epub+zip"}),
    ".mp3": (SourceType.audio, {"audio/mpeg"}),
    ".m4a": (SourceType.audio, {"audio/mp4", "audio/x-m4a"}),
    ".wav": (SourceType.audio, {"audio/wav", "audio/x-wav"}),
    ".ogg": (SourceType.audio, {"audio/ogg"}),
    ".flac": (SourceType.audio, {"audio/flac"}),
    ".mp4": (SourceType.video, {"video/mp4"}),
    ".webm": (SourceType.video, {"video/webm", "audio/webm"}),
}
CANONICAL_MIME = {
    SourceType.pdf: "application/pdf",
    SourceType.docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    SourceType.txt: "text/plain",
    SourceType.md: "text/markdown",
    SourceType.pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    SourceType.xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    SourceType.csv: "text/csv",
    SourceType.epub: "application/epub+zip",
}
# Media types depend on the extension, not just the source type.
_EXTENSION_MIME = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
}
# The transcription service takes recordings up to this size.
MAX_MEDIA_BYTES = 25 * 1024 * 1024
SUPPORTED_FILES_MESSAGE = (
    "Upload a PDF, Word, PowerPoint, Excel, CSV, EPUB, text or Markdown file, "
    "or an audio or video recording (MP3, M4A, WAV, OGG, FLAC, MP4, WebM)."
)
_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")


class UnsupportedFile(AppError):
    code = "unsupported_file"


class FileTooLarge(AppError):
    status_code = 413
    code = "file_too_large"


@dataclass(frozen=True)
class UploadTicket:
    upload_url: str
    storage_key: str
    content_type: str
    expires_in: int


def file_type_for(filename: str) -> SourceType:
    suffix = PurePath(filename).suffix.lower()
    if suffix not in _FILE_TYPES:
        raise UnsupportedFile(SUPPORTED_FILES_MESSAGE)
    return _FILE_TYPES[suffix][0]


def _upload_prefix(workspace_id: uuid.UUID) -> str:
    return f"workspaces/{workspace_id}/uploads/"


def _safe_filename(filename: str) -> str:
    name = PurePath(filename).name
    stem, suffix = PurePath(name).stem, PurePath(name).suffix.lower()
    safe = _SAFE_NAME.sub("-", stem).strip("-.")[:80] or "file"
    return f"{safe}{suffix}"


def _title_from_filename(filename: str) -> str:
    stem = PurePath(PurePath(filename).name).stem
    return (re.sub(r"[_]+", " ", stem).strip() or "Untitled")[:500]


async def create_upload(
    storage: ObjectStorage,
    workspace: Workspace,
    *,
    filename: str,
    size_bytes: int,
    max_bytes: int,
    expires_in: int,
) -> UploadTicket:
    source_type = file_type_for(filename)
    if source_type.is_media and size_bytes > MAX_MEDIA_BYTES:
        raise FileTooLarge(
            "Audio and video files can be up to 25 MB. Try a shorter or compressed recording.",
            details={"max_bytes": MAX_MEDIA_BYTES},
        )
    if size_bytes > max_bytes:
        raise FileTooLarge(
            f"This file is larger than the {max_bytes // (1024 * 1024)} MB limit.",
            details={"max_bytes": max_bytes},
        )
    if size_bytes <= 0:
        raise UnsupportedFile("This file is empty.")
    key = f"{_upload_prefix(workspace.id)}{uuid7()}/{_safe_filename(filename)}"
    content_type = _EXTENSION_MIME.get(PurePath(filename).suffix.lower()) or CANONICAL_MIME[source_type]
    url = await storage.presigned_put(key, content_type=content_type, content_length=size_bytes)
    return UploadTicket(upload_url=url, storage_key=key, content_type=content_type, expires_in=expires_in)


async def register_file(
    session: AsyncSession,
    storage: ObjectStorage,
    workspace: Workspace,
    user_id: str,
    *,
    storage_key: str,
    filename: str,
    title: str | None,
    max_bytes: int,
) -> Source:
    if not storage_key.startswith(_upload_prefix(workspace.id)) or ".." in storage_key:
        raise AppError("This upload doesn't belong to this workspace.", code="invalid_upload")
    source_type = file_type_for(filename)
    size = await storage.size(storage_key)
    if size is None:
        raise AppError("The upload wasn't found. Upload the file again.", code="upload_missing")
    limit = min(max_bytes, MAX_MEDIA_BYTES) if source_type.is_media else max_bytes
    if size > limit:
        await storage.delete(storage_key)
        raise FileTooLarge(f"This file is larger than the {limit // (1024 * 1024)} MB limit.")
    existing = await session.scalar(
        select(Source.id).where(Source.workspace_id == workspace.id, Source.storage_key == storage_key)
    )
    if existing is not None:
        raise Conflict("This upload is already registered.", code="already_registered")
    source = Source(
        workspace_id=workspace.id,
        type=source_type,
        title=(title or "").strip()[:500] or _title_from_filename(filename),
        storage_key=storage_key,
        mime_type=_EXTENSION_MIME.get(PurePath(filename).suffix.lower()) or CANONICAL_MIME[source_type],
        size_bytes=size,
        created_by=user_id,
        metadata_={"filename": PurePath(filename).name, "title_locked": True},
    )
    session.add(source)
    await session.flush()
    return source


async def register_link(
    session: AsyncSession, workspace: Workspace, user_id: str, *, url: str, title: str | None
) -> Source:
    url = url.strip()
    source_type = SourceType.youtube if is_youtube_url(url) else SourceType.url
    duplicate = await session.scalar(
        select(Source.title).where(
            Source.workspace_id == workspace.id,
            Source.uri == url,
            Source.archived_at.is_(None),
            Source.status != SourceStatus.failed,
        )
    )
    if duplicate is not None:
        raise Conflict(f'This link is already in your workspace as "{duplicate}".', code="duplicate_source")
    custom_title = (title or "").strip()[:500]
    source = Source(
        workspace_id=workspace.id,
        type=source_type,
        title=custom_title or url[:500],
        uri=url,
        created_by=user_id,
        metadata_={"title_locked": bool(custom_title)},
    )
    session.add(source)
    await session.flush()
    return source


async def get_source(session: AsyncSession, workspace_id: uuid.UUID, source_id: uuid.UUID) -> Source:
    source = await session.scalar(
        select(Source).where(
            Source.id == source_id,
            Source.workspace_id == workspace_id,
            Source.archived_at.is_(None),
            Source.type != SourceType.page,
        )
    )
    if source is None:
        raise NotFound("Source not found.")
    return source


async def get_source_text(session: AsyncSession, workspace_id: uuid.UUID, source_id: uuid.UUID) -> str | None:
    await get_source(session, workspace_id, source_id)
    text: str | None = await session.scalar(
        select(Source.text).where(Source.id == source_id, Source.workspace_id == workspace_id)
    )
    return text


async def list_sources(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    cursor: str | None,
    limit: int = DEFAULT_LIMIT,
    status: SourceStatus | None = None,
    source_type: SourceType | None = None,
    tag: str | None = None,
) -> tuple[list[Source], str | None]:
    """Newest first, optionally filtered by status, type and tag."""
    stmt = (
        select(Source)
        .where(
            Source.workspace_id == workspace_id, Source.archived_at.is_(None), Source.type != SourceType.page
        )
        .order_by(Source.id.desc())
        .limit(limit + 1)
    )
    if status is not None:
        stmt = stmt.where(Source.status == status)
    if source_type is not None:
        stmt = stmt.where(Source.type == source_type)
    if tag:
        stmt = stmt.where(Source.tags.contains([tag.strip().lower()]))
    after = decode_cursor(cursor)
    if after is not None:
        stmt = stmt.where(Source.id < uuid.UUID(str(after.get("id"))))
    rows = list((await session.scalars(stmt)).all())
    items = rows[:limit]
    return items, (encode_cursor({"id": items[-1].id}) if len(rows) > limit else None)


async def retry_source(session: AsyncSession, workspace_id: uuid.UUID, source_id: uuid.UUID) -> Source:
    source = await get_source(session, workspace_id, source_id)
    if source.status != SourceStatus.failed:
        raise Conflict("Only sources that failed can be retried.", code="not_failed")
    source.status = SourceStatus.pending
    source.progress = 0
    source.error = None
    await session.flush()
    return source


async def update_source(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    source_id: uuid.UUID,
    *,
    title: str | None,
    tags: list[str] | None,
) -> Source:
    source = await get_source(session, workspace_id, source_id)
    if title is not None and title != source.title:
        source.title = title
        # Keep the member's title when the source is re-fetched.
        source.metadata_ = {**(source.metadata_ or {}), "title_locked": True}
    if tags is not None:
        source.tags = list(dict.fromkeys(t for t in tags if t))
    await session.flush()
    return source


async def tag_counts(session: AsyncSession, workspace_id: uuid.UUID) -> list[tuple[str, int]]:
    """Every tag in use, with how many sources carry it, most used first."""
    tag = func.jsonb_array_elements_text(Source.tags).table_valued("value").alias("tag")
    rows = await session.execute(
        select(tag.c.value, func.count())
        .select_from(Source)
        .join(tag, true())
        .where(
            Source.workspace_id == workspace_id, Source.archived_at.is_(None), Source.type != SourceType.page
        )
        .group_by(tag.c.value)
        .order_by(func.count().desc(), tag.c.value)
    )
    return [(str(name), int(count)) for name, count in rows.all()]


async def refresh_source(session: AsyncSession, workspace_id: uuid.UUID, source_id: uuid.UUID) -> Source:
    """Fetch a web page or video again. Its passages keep answering until the new ones are ready."""
    source = await get_source(session, workspace_id, source_id)
    if source.type not in (SourceType.url, SourceType.youtube):
        raise Conflict("Only web pages and videos can be re-fetched.", code="not_refreshable")
    if source.status in (SourceStatus.pending, SourceStatus.processing):
        raise Conflict("This source is already being processed.", code="in_progress")
    source.status = SourceStatus.pending
    source.progress = 0
    source.error = None
    await session.flush()
    return source


async def summarize_source(
    session: AsyncSession, fast_chat: ChatModel, workspace_id: uuid.UUID, source_id: uuid.UUID
) -> Source:
    """Write (or rewrite) a ready source's summary from the start of its text."""
    source = await get_source(session, workspace_id, source_id)
    if source.status != SourceStatus.ready:
        raise Conflict("The source isn't ready yet.", code="not_ready")
    text = await get_source_text(session, workspace_id, source_id)
    summary = await write_summary(fast_chat, source.title, (text or "")[:EXCERPT_CHARS])
    if not summary:
        raise AppError(
            "Couldn't write a summary right now. Please try again.", code="summary_failed", status_code=503
        )
    source.summary = summary
    await session.flush()
    return source


async def archive_source(
    session: AsyncSession, storage: ObjectStorage, workspace_id: uuid.UUID, source_id: uuid.UUID
) -> None:
    """Soft-delete: the row stays (old answers still show the citation title) but its chunks and
    file are removed, so it no longer appears anywhere or feeds answers."""
    source = await get_source(session, workspace_id, source_id)
    source.archived_at = utcnow()
    source.text = None
    source.chunk_count = 0
    await session.execute(
        delete(Chunk).where(Chunk.source_id == source.id, Chunk.workspace_id == workspace_id)
    )
    await session.flush()
    if source.storage_key:
        await storage.delete(source.storage_key)


async def list_chunks(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    source_id: uuid.UUID,
    *,
    cursor: str | None,
    limit: int = DEFAULT_LIMIT,
) -> tuple[list[Chunk], str | None]:
    await get_source(session, workspace_id, source_id)
    stmt = (
        select(Chunk)
        .where(Chunk.workspace_id == workspace_id, Chunk.source_id == source_id)
        .order_by(Chunk.ordinal)
        .limit(limit + 1)
    )
    after = decode_cursor(cursor)
    if after is not None:
        stmt = stmt.where(Chunk.ordinal > int(after.get("ordinal", -1)))
    rows = list((await session.scalars(stmt)).all())
    items = rows[:limit]
    return items, (encode_cursor({"ordinal": items[-1].ordinal}) if len(rows) > limit else None)


async def suggested_questions(
    session: AsyncSession, workspace_id: uuid.UUID, *, limit: int = 6
) -> list[dict[str, str]]:
    """Starter questions from the most recently added ready sources: the first question of each
    source, then further ones until `limit`."""
    rows = (
        await session.execute(
            select(Source.id, Source.title, Source.metadata_["suggested_questions"])
            .where(
                Source.workspace_id == workspace_id,
                Source.archived_at.is_(None),
                Source.type != SourceType.page,
                Source.status == SourceStatus.ready,
                Source.metadata_.has_key("suggested_questions"),
            )
            .order_by(Source.id.desc())
            .limit(limit)
        )
    ).all()
    per_source = [
        [
            {"question": q, "source_id": str(sid), "source_title": title}
            for q in (items or [])
            if isinstance(q, str)
        ]
        for sid, title, items in rows
    ]
    questions: list[dict[str, str]] = []
    for round_index in range(3):
        for items in per_source:
            if round_index < len(items) and len(questions) < limit:
                questions.append(items[round_index])
    return questions


async def count_ready(session: AsyncSession, workspace_id: uuid.UUID) -> int:
    count = await session.scalar(
        select(func.count())
        .select_from(Source)
        .where(
            Source.workspace_id == workspace_id,
            Source.archived_at.is_(None),
            Source.type != SourceType.page,
            Source.status == SourceStatus.ready,
        )
    )
    return int(count or 0)


async def mark_pending_failed(session: AsyncSession, source_id: uuid.UUID, message: str) -> None:
    await session.execute(
        update(Source)
        .where(Source.id == source_id)
        .values(status=SourceStatus.failed, error=message, progress=0)
    )
