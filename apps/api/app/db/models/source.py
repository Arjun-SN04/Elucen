import enum
import uuid
from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import BigInteger, Computed, ForeignKey, Index, Integer, SmallInteger, String, Text
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, deferred, mapped_column

from app.db.base import Base, Timestamps, UUIDPrimaryKey
from app.db.models.workspace import _pg_enum

# Fixed by the schema. Changing the embedding model to one with another size needs a migration
# and a re-embed job (see docs/DECISIONS.md).
EMBEDDING_DIMENSIONS = 1536


class SourceType(enum.StrEnum):
    pdf = "pdf"
    docx = "docx"
    txt = "txt"
    md = "md"
    url = "url"
    youtube = "youtube"
    # A workspace page, indexed so chat can cite it. Hidden from the sources list.
    page = "page"
    pptx = "pptx"
    xlsx = "xlsx"
    csv = "csv"
    epub = "epub"
    audio = "audio"
    video = "video"

    @property
    def is_media(self) -> bool:
        return self in (SourceType.audio, SourceType.video)

    @property
    def is_file(self) -> bool:
        return self in _FILE_TYPES


_FILE_TYPES = {
    SourceType.pdf,
    SourceType.docx,
    SourceType.txt,
    SourceType.md,
    SourceType.pptx,
    SourceType.xlsx,
    SourceType.csv,
    SourceType.epub,
    SourceType.audio,
    SourceType.video,
}


class SourceStatus(enum.StrEnum):
    pending = "pending"
    processing = "processing"
    ready = "ready"
    failed = "failed"


class Source(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "sources"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    type: Mapped[SourceType] = mapped_column(_pg_enum(SourceType, "source_type"))
    title: Mapped[str] = mapped_column(String(500))
    status: Mapped[SourceStatus] = mapped_column(
        _pg_enum(SourceStatus, "source_status"),
        default=SourceStatus.pending,
        server_default=SourceStatus.pending.value,
    )
    progress: Mapped[int] = mapped_column(SmallInteger, default=0, server_default="0")
    error: Mapped[str | None] = mapped_column(Text)
    uri: Mapped[str | None] = mapped_column(Text)
    storage_key: Mapped[str | None] = mapped_column(Text)
    mime_type: Mapped[str | None] = mapped_column(String(255))
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    page_count: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(BigInteger)
    metadata_: Mapped[dict[str, Any]] = mapped_column("metadata", JSONB, default=dict, server_default="{}")
    content_hash: Mapped[str | None] = mapped_column(String(64))
    # Full extracted text; chunk locators' char_start/char_end index into it. Deferred so lists
    # don't load it.
    text: Mapped[str | None] = deferred(mapped_column(Text))
    chunk_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Short labels members use to group and filter sources.
    tags: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    # A two or three sentence AI summary, written during ingestion.
    summary: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[str] = mapped_column(Text)
    archived_at: Mapped[datetime | None]

    __table_args__ = (
        Index("ix_sources_workspace_id_id", "workspace_id", "id"),
        Index("ix_sources_workspace_id_content_hash", "workspace_id", "content_hash"),
        Index("ix_sources_tags", "tags", postgresql_using="gin"),
    )


class Chunk(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "chunks"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    source_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sources.id", ondelete="CASCADE"))
    ordinal: Mapped[int] = mapped_column(Integer)
    content: Mapped[str] = mapped_column(Text)
    token_count: Mapped[int] = mapped_column(Integer)
    embedding: Mapped[list[float]] = mapped_column(Vector(EMBEDDING_DIMENSIONS))
    tsv: Mapped[str] = mapped_column(TSVECTOR, Computed("to_tsvector('english', content)", persisted=True))
    # {page, page_end, heading_path, start_ms, end_ms, char_start, char_end}
    locator: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")

    __table_args__ = (
        Index(
            "ix_chunks_embedding_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
        Index("ix_chunks_tsv", "tsv", postgresql_using="gin"),
        Index("ix_chunks_workspace_id_source_id", "workspace_id", "source_id"),
    )
