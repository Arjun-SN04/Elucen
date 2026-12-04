import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import AnyHttpUrl, Field, StringConstraints

from app.db.models import Source, SourceStatus, SourceType
from app.schemas.common import ApiModel

Title = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
Filename = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]


class UploadUrlRequest(ApiModel):
    filename: Filename
    size_bytes: int = Field(gt=0)


class UploadUrlOut(ApiModel):
    upload_url: str
    storage_key: str
    # Send exactly these headers with the PUT; they are part of the signature.
    headers: dict[str, str]
    expires_in: int


class FileSourceCreate(ApiModel):
    kind: Literal["file"] = "file"
    storage_key: Annotated[str, StringConstraints(min_length=1, max_length=1024)]
    filename: Filename
    title: Title | None = None


class LinkSourceCreate(ApiModel):
    kind: Literal["link"] = "link"
    url: AnyHttpUrl
    title: Title | None = None


SourceCreate = Annotated[FileSourceCreate | LinkSourceCreate, Field(discriminator="kind")]


class SourceOut(ApiModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    type: SourceType
    title: str
    status: SourceStatus
    progress: int
    error: str | None
    uri: str | None
    mime_type: str | None
    size_bytes: int | None
    page_count: int | None
    duration_ms: int | None
    chunk_count: int
    metadata: dict[str, Any]
    tags: list[str] = Field(default_factory=list)
    summary: str | None = None
    created_by: str
    created_at: datetime
    updated_at: datetime

    @classmethod
    def build(cls, source: Source) -> "SourceOut":
        hidden = {"title_locked", "page_starts"}
        metadata = {k: v for k, v in (source.metadata_ or {}).items() if k not in hidden}
        return cls(
            id=source.id,
            workspace_id=source.workspace_id,
            type=source.type,
            title=source.title,
            status=source.status,
            progress=source.progress,
            error=source.error,
            uri=source.uri,
            mime_type=source.mime_type,
            size_bytes=source.size_bytes,
            page_count=source.page_count,
            duration_ms=source.duration_ms,
            chunk_count=source.chunk_count,
            metadata=metadata,
            tags=list(source.tags or []),
            summary=source.summary,
            created_by=source.created_by,
            created_at=source.created_at,
            updated_at=source.updated_at,
        )


class SourceTextOut(ApiModel):
    text: str


class FileUrlOut(ApiModel):
    url: str
    expires_in: int


class ChunkOut(ApiModel):
    id: uuid.UUID
    source_id: uuid.UUID
    ordinal: int
    content: str
    token_count: int
    locator: dict[str, Any]


class SuggestedQuestion(ApiModel):
    question: str
    source_id: uuid.UUID
    source_title: str


class SuggestedQuestionsOut(ApiModel):
    items: list[SuggestedQuestion]


Tag = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=32)]


class SourceUpdate(ApiModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)] | None = (
        None
    )
    tags: Annotated[list[Tag], Field(max_length=10)] | None = None


class TagCount(ApiModel):
    tag: str
    count: int


class DriveImportIn(ApiModel):
    """Files picked in Google Picker, with the short-lived token Google gave the browser."""

    access_token: Annotated[str, StringConstraints(min_length=10, max_length=4096)]
    file_ids: Annotated[
        list[Annotated[str, StringConstraints(max_length=200)]], Field(min_length=1, max_length=20)
    ]


class DriveImportFailure(ApiModel):
    file_id: str
    name: str | None
    error: str


class DriveImportOut(ApiModel):
    sources: list[SourceOut]
    failed: list[DriveImportFailure]
