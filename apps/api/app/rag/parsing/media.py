"""Speech-to-text for audio and video files (Groq Whisper) and OCR for scanned PDFs (Gemini).

Both are behind small protocols so tests use deterministic fakes.
"""

import base64
import re
from typing import Any, Protocol

import httpx
import litellm
import pymupdf
import structlog

from app.rag.types import ParsedDocument, ParseError, Segment

log = structlog.get_logger(__name__)

GROQ_TRANSCRIBE_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
# Groq's limit for a single transcription request on the free tier.
MAX_MEDIA_BYTES = 25 * 1024 * 1024
OCR_MAX_PAGES = 40
OCR_DPI = 150


class Transcriber(Protocol):
    async def transcribe(self, data: bytes, filename: str) -> ParsedDocument: ...


class PageReader(Protocol):
    async def read_page(self, png: bytes) -> str: ...


def transcript_document(segments: list[dict[str, Any]], duration: float | None) -> ParsedDocument:
    out = [
        Segment(
            text=str(s.get("text", "")).strip(),
            start_ms=int(float(s.get("start", 0)) * 1000),
            end_ms=int(float(s.get("end", 0)) * 1000),
        )
        for s in segments
        # Whisper returns "." or similar for silence or music: keep only segments with words.
        if re.search(r"\w", str(s.get("text", "")))
    ]
    if not out:
        raise ParseError("No speech was found in this recording.")
    return ParsedDocument(segments=out, duration_ms=int(duration * 1000) if duration else out[-1].end_ms)


class GroqWhisper:
    def __init__(
        self, api_key: str, model: str = "whisper-large-v3-turbo", *, timeout: float = 600.0
    ) -> None:
        self._key = api_key
        self._model = model
        self._timeout = timeout

    async def transcribe(self, data: bytes, filename: str) -> ParsedDocument:
        if len(data) > MAX_MEDIA_BYTES:
            raise ParseError(
                "Audio and video files can be up to 25 MB. Try a shorter or compressed recording."
            )
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                resp = await client.post(
                    GROQ_TRANSCRIBE_URL,
                    headers={"Authorization": f"Bearer {self._key}"},
                    data={
                        "model": self._model,
                        "response_format": "verbose_json",
                        "timestamp_granularities[]": "segment",
                    },
                    files={"file": (filename or "recording", data)},
                )
        except httpx.HTTPError as exc:
            raise ParseError("The transcription service couldn't be reached. Try again in a moment.") from exc
        if resp.status_code >= 400:
            log.warning("transcription_failed", status=resp.status_code, body=resp.text[:300])
            raise ParseError(
                "This recording couldn't be transcribed. Check that it's a supported audio or video file."
            )
        body = resp.json()
        return transcript_document(body.get("segments") or [], body.get("duration"))


class GeminiPageReader:
    """Reads the text on a page image with a vision model (for scanned PDFs)."""

    def __init__(self, model: str, api_key: str) -> None:
        self._model = model
        self._key = api_key

    async def read_page(self, png: bytes) -> str:
        image = "data:image/png;base64," + base64.b64encode(png).decode()
        response = await litellm.acompletion(
            model=self._model,
            api_key=self._key,
            temperature=0,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": "Transcribe all the text on this scanned page, in reading order. "
                            "Keep headings and paragraphs on separate lines. Reply with the text only.",
                        },
                        {"type": "image_url", "image_url": {"url": image}},
                    ],
                }
            ],
        )
        return str(response.choices[0].message.content or "").strip()


class FakeTranscriber:
    async def transcribe(self, data: bytes, filename: str) -> ParsedDocument:
        return transcript_document(
            [
                {"start": 0.0, "end": 4.0, "text": f"This is a recording called {filename}."},
                {"start": 4.0, "end": 9.5, "text": "The speaker mentions Audiomarker123 at this point."},
            ],
            9.5,
        )


class FakePageReader:
    async def read_page(self, png: bytes) -> str:
        return "Scanned page text mentioning Ocrmarker456."


async def ocr_pdf(data: bytes, reader: PageReader, *, max_pages: int = OCR_MAX_PAGES) -> ParsedDocument:
    """Text for a scanned PDF, read page by page from rendered images."""
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except (RuntimeError, ValueError) as exc:
        raise ParseError("This PDF couldn't be opened. It may be damaged.") from exc
    with doc:
        total = doc.page_count
        images = [
            page.get_pixmap(dpi=OCR_DPI).tobytes("png")
            for page in (doc[i] for i in range(min(total, max_pages)))
        ]
    segments: list[Segment] = []
    for number, png in enumerate(images, start=1):
        try:
            text = await reader.read_page(png)
        except Exception as exc:  # one unreadable page shouldn't sink the document
            log.warning("ocr_page_failed", page=number, error=type(exc).__name__)
            continue
        for para in (p.strip() for p in text.split("\n\n")):
            if para:
                segments.append(Segment(text=para, page=number))
    if not segments:
        raise ParseError("No text could be read from this scanned PDF.")
    meta: dict[str, Any] = {"ocr": True}
    if total > max_pages:
        meta["ocr_pages"] = max_pages
    return ParsedDocument(segments=segments, page_count=total, metadata=meta)
