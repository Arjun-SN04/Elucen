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


def detect_file_type(data: bytes, declared: SourceType) -> SourceType:
    """Return the real type of an uploaded file, or raise if it isn't one we accept.

    TXT and MD can't be told apart by content, so for text files the declared type wins.
    """
    if data.startswith(b"%PDF-"):
        return SourceType.pdf
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                if "word/document.xml" in archive.namelist():
                    return SourceType.docx
        except zipfile.BadZipFile:
            pass
        raise ParseError("This file isn't a supported document. Upload a PDF, DOCX, TXT or Markdown file.")
    if _looks_like_text(data):
        if declared in {SourceType.txt, SourceType.md}:
            return declared
        raise ParseError(f"This file is plain text, not a {declared.value.upper()} file.")
    raise ParseError("This file isn't a supported document. Upload a PDF, DOCX, TXT or Markdown file.")
