"""The ingestion pipeline (docs/RAG.md, "Ingestion"): fetch -> validate -> parse -> chunk ->
embed -> store, publishing progress at each stage.

Runs inside the Celery task `ingest_source`, but is a plain async function so tests can
run it directly with fakes.
"""

import asyncio
import hashlib
import uuid
from dataclasses import dataclass
from typing import Any

import structlog
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import tracing
from app.core.events import EventBus
from app.db.base import utcnow
from app.db.models import Chunk, PageContent, Source, SourceStatus, SourceType, UsageEvent, UsageKind
from app.llm.client import ChatModel, LLMError
from app.rag.chunking import ChunkedDocument, chunk_document, embedding_text
from app.rag.embedding import Embedder, EmbeddingError
from app.rag.parsing.docling_pdf import PdfConverter, parse_pdf_pages
from app.rag.parsing.docx import parse_docx
from app.rag.parsing.media import PageReader, Transcriber, ocr_pdf
from app.rag.parsing.office import parse_csv, parse_epub, parse_pptx, parse_xlsx
from app.rag.parsing.pdf import ScannedPdf, parse_pdf
from app.rag.parsing.sniff import detect_file_type
from app.rag.parsing.text import decode_text, parse_text
from app.rag.parsing.web import parse_url
from app.rag.parsing.youtube import parse_youtube
from app.rag.prompting import clean_summary, parse_questions, suggest_messages, summary_messages
from app.rag.types import ParsedDocument, ParseError, Segment
from app.services.databases import row_properties_text
from app.services.page_text import parsed_document
from app.storage.s3 import ObjectStorage

log = structlog.get_logger(__name__)

GENERIC_ERROR = "Something went wrong while processing this source. Try again."
EXCERPT_CHARS = 6000


@dataclass(frozen=True)
class IngestionDeps:
    sessionmaker: async_sessionmaker[AsyncSession]
    storage: ObjectStorage
    embedder: Embedder
    fast_chat: ChatModel
    events: EventBus
    max_upload_bytes: int
    embedding_batch_size: int = 64
    youtube_proxy_url: str | None = None
    # Speech-to-text for audio and video, and OCR for scanned PDFs (None = not available).
    transcriber: Transcriber | None = None
    page_reader: PageReader | None = None
    # Layout-aware PDF parsing (Docling), tried before PyMuPDF when set.
    pdf_converter: PdfConverter | None = None


class _Progress:
    def __init__(self, deps: IngestionDeps, source: Source) -> None:
        self._deps = deps
        self._source_id = source.id
        self._workspace_id = source.workspace_id

    async def __call__(self, status: SourceStatus, progress: int, message: str, **extra: Any) -> None:
        async with self._deps.sessionmaker() as session:
            source = await session.get(Source, self._source_id)
            if source is None or source.archived_at is not None:
                return
            source.status = status
            source.progress = progress
            if status == SourceStatus.failed:
                source.error = message
            await session.commit()
        await self.publish(status, progress, message, **extra)

    async def publish(self, status: SourceStatus, progress: int, message: str, **extra: Any) -> None:
        event = {
            "type": "source",
            "source_id": str(self._source_id),
            "status": status.value,
            "progress": progress,
            "message": message,
            **extra,
        }
        try:
            await self._deps.events.publish(self._workspace_id, event)
        except Exception:  # progress is best-effort; never fail ingestion over it
            log.warning("progress_publish_failed", source_id=str(self._source_id), exc_info=True)


async def _parse_file(
    data: bytes, declared: SourceType, deps: "IngestionDeps", filename: str, progress: "_Progress"
) -> tuple[ParsedDocument, SourceType]:
    actual = detect_file_type(data, declared)
    if actual != declared:
        raise ParseError(f"This file's content is {actual.value.upper()}, not {declared.value.upper()}.")
    if actual == SourceType.pdf:
        if deps.pdf_converter is not None:
            await progress(SourceStatus.processing, 22, "Reading the layout")
            try:
                pages = await asyncio.to_thread(deps.pdf_converter.pages, data)
                return parse_pdf_pages(pages), actual
            except Exception:  # Docling failed on this file: fall back to the standard parser
                log.warning("docling_failed", exc_info=True)
        try:
            return await asyncio.to_thread(parse_pdf, data), actual
        except ScannedPdf:
            if deps.page_reader is None:
                raise ParseError(
                    "No text found in this PDF, and reading scanned pages isn't set up."
                ) from None
            await progress(SourceStatus.processing, 22, "Reading scanned pages")
            return await ocr_pdf(data, deps.page_reader), actual
    if actual == SourceType.docx:
        return await asyncio.to_thread(parse_docx, data), actual
    if actual == SourceType.pptx:
        return await asyncio.to_thread(parse_pptx, data), actual
    if actual == SourceType.xlsx:
        return await asyncio.to_thread(parse_xlsx, data), actual
    if actual == SourceType.epub:
        return await asyncio.to_thread(parse_epub, data), actual
    if actual == SourceType.csv:
        return parse_csv(decode_text(data), name=filename.rsplit(".", 1)[0] or "Table"), actual
    if actual.is_media:
        if deps.transcriber is None:
            raise ParseError("Transcribing recordings isn't set up on this server.")
        await progress(SourceStatus.processing, 22, "Transcribing")
        return await deps.transcriber.transcribe(data, filename), actual
    return parse_text(decode_text(data), markdown=actual == SourceType.md), actual


async def _find_duplicate(session: AsyncSession, source: Source, content_hash: str) -> str | None:
    title: str | None = await session.scalar(
        select(Source.title).where(
            Source.workspace_id == source.workspace_id,
            Source.content_hash == content_hash,
            Source.id != source.id,
            Source.archived_at.is_(None),
            Source.status != SourceStatus.failed,
        )
    )
    return title


async def _embed(
    deps: IngestionDeps, title: str, chunked: ChunkedDocument, progress: _Progress
) -> tuple[list[list[float]], int, str]:
    texts = [embedding_text(title, c) for c in chunked.chunks]
    vectors: list[list[float]] = []
    tokens = 0
    model = deps.embedder.model
    batch = deps.embedding_batch_size
    for start in range(0, len(texts), batch):
        result = await deps.embedder.embed(texts[start : start + batch])
        vectors.extend(result.vectors)
        tokens += result.tokens
        model = result.model
        done = min(len(texts), start + batch)
        await progress(
            SourceStatus.processing,
            40 + int(50 * done / len(texts)),
            f"Embedding ({done}/{len(texts)} chunks)",
        )
    return vectors, tokens, model


def _excerpt(chunked: ChunkedDocument) -> str:
    excerpt = ""
    for chunk in chunked.chunks:
        if len(excerpt) + len(chunk.content) > EXCERPT_CHARS:
            break
        excerpt += chunk.content + "\n\n"
    return excerpt or chunked.text[:EXCERPT_CHARS]


async def write_summary(fast_chat: ChatModel, title: str, excerpt: str) -> str | None:
    """A short summary of a source. Best effort: None when the model fails."""
    try:
        result = await fast_chat.complete(summary_messages(title, excerpt), max_tokens=220)
    except LLMError:
        return None
    return clean_summary(result.text) or None


async def _suggest_questions(deps: IngestionDeps, title: str, chunked: ChunkedDocument) -> list[str]:
    excerpt = _excerpt(chunked)
    try:
        result = await deps.fast_chat.complete(suggest_messages(title, excerpt), max_tokens=200)
    except LLMError:
        return []
    return parse_questions(result.text)


async def ingest(deps: IngestionDeps, source_id: uuid.UUID) -> None:
    async with deps.sessionmaker() as session:
        source = await session.get(Source, source_id)
        if source is None or source.archived_at is not None or source.status == SourceStatus.ready:
            return
        session.expunge(source)
    tracing.bind(workspace_id=source.workspace_id, user_id=source.created_by)
    progress = _Progress(deps, source)
    bound = log.bind(source_id=str(source_id), workspace_id=str(source.workspace_id), type=source.type.value)

    try:
        await progress(SourceStatus.processing, 5, "Starting")
        metadata = dict(source.metadata_ or {})
        if source.type.is_file:
            if not source.storage_key:
                raise ParseError("The uploaded file is missing. Upload it again.")
            await progress(SourceStatus.processing, 10, "Downloading")
            data = await deps.storage.get(source.storage_key)
            if len(data) > deps.max_upload_bytes:
                raise ParseError(
                    f"This file is larger than the {deps.max_upload_bytes // (1024 * 1024)} MB limit."
                )
            content_hash = hashlib.sha256(data).hexdigest()
            await progress(SourceStatus.processing, 20, "Reading the file")
            doc, _ = await _parse_file(
                data, source.type, deps, str(metadata.get("filename") or source.title), progress
            )
        elif source.type == SourceType.page:
            async with deps.sessionmaker() as session:
                content = await session.get(PageContent, uuid.UUID(source.uri or ""))
                properties = await row_properties_text(session, uuid.UUID(source.uri or ""))
            doc = parsed_document(source.title, content.doc_json if content else None)
            if properties:  # a database row: its values are part of the page
                doc.segments.insert(0, Segment(text=properties))
            # The title is part of what's embedded, so a rename counts as a change.
            content_hash = hashlib.sha256(
                (source.title + "\n" + " ".join(s.text for s in doc.segments)).encode()
            ).hexdigest()
        elif source.type == SourceType.youtube:
            await progress(SourceStatus.processing, 15, "Fetching the transcript")
            doc = await parse_youtube(source.uri or "", proxy_url=deps.youtube_proxy_url)
            content_hash = hashlib.sha256(" ".join(s.text for s in doc.segments).encode()).hexdigest()
        else:
            await progress(SourceStatus.processing, 15, "Fetching the page")
            doc = await parse_url(source.uri or "")
            content_hash = hashlib.sha256(" ".join(s.text for s in doc.segments).encode()).hexdigest()

        if source.content_hash == content_hash and source.chunk_count > 0:
            # A re-fetch found the same content: keep the existing passages, nothing to embed.
            async with deps.sessionmaker() as session, session.begin():
                current = await session.get(Source, source_id, with_for_update=True)
                if current is None or current.archived_at is not None:
                    return
                current.metadata_ = {**(current.metadata_ or {}), "fetched_at": utcnow().isoformat()}
                current.status = SourceStatus.ready
                current.progress = 100
                current.error = None
            await progress.publish(
                SourceStatus.ready, 100, "Up to date", title=source.title, chunk_count=source.chunk_count
            )
            bound.info("source_unchanged")
            return

        if source.type != SourceType.page:
            async with deps.sessionmaker() as session:
                duplicate = await _find_duplicate(session, source, content_hash)
            if duplicate is not None:
                raise ParseError(f'This content is already in your workspace as "{duplicate}".')

        title = source.title if metadata.get("title_locked") or not doc.title else doc.title.strip()[:500]
        await progress(SourceStatus.processing, 35, "Splitting into passages")
        chunked = await asyncio.to_thread(chunk_document, doc)
        if not chunked.chunks and source.type == SourceType.page:
            # An empty page: nothing to answer from.
            async with deps.sessionmaker() as session, session.begin():
                await session.execute(delete(Chunk).where(Chunk.source_id == source_id))
                current = await session.get(Source, source_id, with_for_update=True)
                if current is not None:
                    current.chunk_count = 0
                    current.content_hash = content_hash
                    current.status = SourceStatus.ready
                    current.progress = 100
                    current.error = None
            return
        if not chunked.chunks:
            raise ParseError("No text could be extracted from this source.")

        vectors, embed_tokens, embed_model = await _embed(deps, title, chunked, progress)
        if source.type == SourceType.page:
            # Pages are the member's own writing: no summary or starter questions needed.
            questions: list[str] = []
            summary: str | None = None
        else:
            questions, summary = await asyncio.gather(
                _suggest_questions(deps, title, chunked),
                write_summary(deps.fast_chat, title, _excerpt(chunked)),
            )
        metadata.update(doc.metadata)
        if source.type in (SourceType.url, SourceType.youtube):
            metadata["fetched_at"] = utcnow().isoformat()
        if chunked.page_starts:
            metadata["page_starts"] = chunked.page_starts
        if questions:
            metadata["suggested_questions"] = questions

        async with deps.sessionmaker() as session, session.begin():
            current = await session.get(Source, source_id, with_for_update=True)
            if current is None or current.archived_at is not None:
                return
            await session.execute(delete(Chunk).where(Chunk.source_id == source_id))
            session.add_all(
                Chunk(
                    workspace_id=source.workspace_id,
                    source_id=source_id,
                    ordinal=draft.ordinal,
                    content=draft.content,
                    token_count=draft.token_count,
                    embedding=vector,
                    # Page passages carry their page id, so citations can open the page.
                    locator={**draft.locator, "page_id": source.uri}
                    if source.type == SourceType.page
                    else draft.locator,
                )
                for draft, vector in zip(chunked.chunks, vectors, strict=True)
            )
            current.title = title
            current.text = chunked.text
            current.page_count = doc.page_count
            current.duration_ms = doc.duration_ms
            current.content_hash = content_hash
            current.chunk_count = len(chunked.chunks)
            current.metadata_ = metadata
            if summary:
                current.summary = summary
            current.status = SourceStatus.ready
            current.progress = 100
            current.error = None
            session.add(
                UsageEvent(
                    workspace_id=source.workspace_id,
                    user_id=source.created_by,
                    kind=UsageKind.embed,
                    model=embed_model,
                    tokens_in=embed_tokens,
                )
            )
        await progress.publish(SourceStatus.ready, 100, "Ready", title=title, chunk_count=len(chunked.chunks))
        bound.info("source_ingested", chunks=len(chunked.chunks), tokens=embed_tokens)
    except (ParseError, EmbeddingError) as exc:
        bound.info("source_failed", error=str(exc))
        await progress(SourceStatus.failed, 0, str(exc))
    except Exception:
        bound.exception("source_ingestion_crashed")
        await progress(SourceStatus.failed, 0, GENERIC_ERROR)
