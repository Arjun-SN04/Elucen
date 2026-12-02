"""File type detection from content (magic bytes), never from the file extension."""

import io
import zipfile

from app.db.models import SourceType
from app.rag.types import ParseError

_TEXT_SAMPLE = 64 * 1024


def _looks_like_text(data: bytes) -> bool:
    sample = data[:_TEXT_SAMPLE]
    if b"\x00" in sample:
        return False
    try:
        sample.decode("utf-8")
    except UnicodeDecodeError as exc:
        # A multi-byte character may be cut at the sample boundary.
        if exc.start < len(sample) - 4:
            return False
    return True


_UNSUPPORTED = (
    "This file isn't a supported type. Upload a document (PDF, Word, PowerPoint, Excel, CSV, EPUB, "
    "text, Markdown) or an audio or video recording."
)
_ZIP_MARKERS = (
    ("word/document.xml", SourceType.docx),
    ("ppt/presentation.xml", SourceType.pptx),
    ("xl/workbook.xml", SourceType.xlsx),
    ("META-INF/container.xml", SourceType.epub),
)


def _media_type(data: bytes, declared: SourceType) -> SourceType | None:
    """Audio or video from the container's magic bytes. MP4 and WebM can hold either, so the
    declared type (from the extension) decides between audio and video for those."""
    head = data[:16]
    if head.startswith(b"ID3") or head[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return SourceType.audio  # MP3
    if head.startswith(b"RIFF") and head[8:12] == b"WAVE":
        return SourceType.audio
    if head.startswith((b"OggS", b"fLaC")):
        return SourceType.audio
    if head[4:8] == b"ftyp":  # MP4 / M4A
        return declared if declared.is_media else SourceType.video
    if head.startswith(b"\x1a\x45\xdf\xa3"):  # WebM / Matroska
        return declared if declared.is_media else SourceType.video
    return None


def detect_file_type(data: bytes, declared: SourceType) -> SourceType:
    """Return the real type of an uploaded file, or raise if it isn't one we accept.

    TXT, MD and CSV can't be told apart by content, so for text files the declared type wins.
    """
    if data.startswith(b"%PDF-"):
        return SourceType.pdf
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                names = set(archive.namelist())
        except zipfile.BadZipFile:
            names = set()
        for marker, kind in _ZIP_MARKERS:
            if marker in names:
                return kind
        raise ParseError(_UNSUPPORTED)
    media = _media_type(data, declared)
    if media is not None:
        return media
    if _looks_like_text(data):
        if declared in {SourceType.txt, SourceType.md, SourceType.csv}:
            return declared
        raise ParseError(f"This file is plain text, not a {declared.value.upper()} file.")
    raise ParseError(_UNSUPPORTED)
