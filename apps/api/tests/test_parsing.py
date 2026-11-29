import pytest

from app.db.models import SourceType
from app.rag.parsing.docx import parse_docx
from app.rag.parsing.pdf import parse_pdf
from app.rag.parsing.sniff import detect_file_type
from app.rag.parsing.text import parse_text
from app.rag.parsing.web import ensure_public_url, parse_html
from app.rag.parsing.youtube import youtube_video_id
from app.rag.types import ParseError
from tests.helpers import make_docx, make_pdf


def test_pdf_keeps_pages_and_detects_headings() -> None:
    doc = parse_pdf(make_pdf(pages=4))
    assert doc.page_count == 4
    assert doc.title == "Field Guide"
    pages = {s.page for s in doc.segments}
    assert pages == {1, 2, 3, 4}
    headings = [s for s in doc.segments if s.is_heading]
    assert [h.text for h in headings] == ["Field Guide", "Second Part"]
    marker = next(s for s in doc.segments if "Marker003" in s.text)
    assert marker.page == 3
    assert marker.heading_path == ("Second Part",)


def test_pdf_without_text_is_rejected() -> None:
    import pymupdf

    blank = pymupdf.open()
    blank.new_page()
    with pytest.raises(ParseError, match="No text"):
        parse_pdf(blank.tobytes())


def test_damaged_pdf_is_rejected() -> None:
    with pytest.raises(ParseError):
        parse_pdf(b"%PDF-1.7 not really a pdf")


def test_docx_keeps_heading_hierarchy_and_tables() -> None:
    doc = parse_docx(make_docx())
    assert doc.title == "Quarterly Report"
    costs = next(s for s in doc.segments if "Operating costs" in s.text)
    assert costs.heading_path == ("Quarterly Report", "Costs")
    table = next(s for s in doc.segments if "Europe" in s.text)
    assert "Region | Revenue" in table.text
    outlook = next(s for s in doc.segments if "steady growth" in s.text)
    assert outlook.heading_path == ("Outlook",)


def test_markdown_headings_and_code_fences() -> None:
    text = "# Guide\n\nIntro text.\n\n## Setup\n\n```\n# not a heading\n```\n\nRun it.\n\n# Usage\nUse it."
    doc = parse_text(text, markdown=True)
    assert doc.title == "Guide"
    headings = [(s.text, s.heading_path) for s in doc.segments if s.is_heading]
    assert headings == [("Guide", ("Guide",)), ("Setup", ("Guide", "Setup")), ("Usage", ("Usage",))]
    code = next(s for s in doc.segments if "not a heading" in s.text)
    assert code.heading_path == ("Guide", "Setup")


def test_plain_text_has_no_headings() -> None:
    doc = parse_text("# just text\n\nsecond paragraph", markdown=False)
    assert not any(s.is_heading for s in doc.segments)
    assert len(doc.segments) == 2


@pytest.mark.parametrize(
    ("data", "declared", "expected"),
    [
        (make_pdf(1), SourceType.pdf, SourceType.pdf),
        (make_pdf(1), SourceType.txt, SourceType.pdf),
        (make_docx(), SourceType.docx, SourceType.docx),
        (b"# hello\n\nworld", SourceType.md, SourceType.md),
        ("café notes".encode(), SourceType.txt, SourceType.txt),
    ],
)
def test_file_type_comes_from_content(data: bytes, declared: SourceType, expected: SourceType) -> None:
    assert detect_file_type(data, declared) == expected


@pytest.mark.parametrize(
    "data",
    [b"\x89PNG\r\n\x1a\n\x00\x00binary", b"PK\x03\x04 a zip that is not docx", b"MZ\x90\x00\x03\x00exe"],
)
def test_unsupported_content_is_rejected(data: bytes) -> None:
    with pytest.raises(ParseError):
        detect_file_type(data, SourceType.pdf)


def test_text_declared_as_pdf_is_rejected() -> None:
    with pytest.raises(ParseError, match="plain text"):
        detect_file_type(b"just text", SourceType.pdf)


@pytest.mark.parametrize(
    ("url", "video_id"),
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://youtu.be/dQw4w9WgXcQ?t=42", "dQw4w9WgXcQ"),
        ("https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=x", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/channel/abc", None),
        ("https://example.com/watch?v=dQw4w9WgXcQ", None),
        ("https://www.youtube.com/watch?v=short", None),
    ],
)
def test_youtube_video_id(url: str, video_id: str | None) -> None:
    assert youtube_video_id(url) == video_id


@pytest.mark.parametrize(
    "url",
    [
        "http://localhost:8000/v1/health",
        "http://127.0.0.1/",
        "http://10.0.0.5/admin",
        "http://192.168.1.1/",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]/",
        "http://[::ffff:127.0.0.1]/",
        "file:///etc/passwd",
        "ftp://example.com/file",
    ],
)
async def test_private_and_non_http_urls_are_refused(url: str) -> None:
    with pytest.raises(ParseError):
        await ensure_public_url(url)


def test_html_main_content_extraction() -> None:
    html = """<html><head><title>Bees and Pollination</title></head><body>
    <nav>Home | About | Contact</nav>
    <article><h1>Bees and Pollination</h1>
    <p>Honey bees pollinate about a third of the crops we eat, carrying pollen between flowers.</p>
    <h2>Why it matters</h2>
    <p>Without pollinators many fruits and vegetables would produce far smaller harvests each year.</p>
    </article><footer>Copyright 2026</footer></body></html>"""
    doc = parse_html(html, "https://example.com/bees")
    assert doc.title == "Bees and Pollination"
    text = " ".join(s.text for s in doc.segments)
    assert "pollinate about a third" in text
    assert "Copyright" not in text
    harvest = next(s for s in doc.segments if "harvests" in s.text)
    assert harvest.heading_path[-1] == "Why it matters"


def test_web_markdown_is_cleaned() -> None:
    from app.rag.parsing.web import clean_markdown

    raw = "**Photosynthesis**<sup>\\[note 1\\]</sup> is a process[12] used by plants\\[a\\]. It uses CO\\_2 and *light*."
    assert clean_markdown(raw) == "Photosynthesis is a process used by plants. It uses CO_2 and *light*."


def test_youtube_transcript_becomes_timed_segments(monkeypatch: pytest.MonkeyPatch) -> None:
    import asyncio
    from dataclasses import dataclass

    from app.rag.chunking import chunk_document
    from app.rag.parsing import youtube

    @dataclass
    class Snippet:
        text: str
        start: float
        duration: float

    class Transcript:
        language_code = "en"

        def fetch(self) -> list[Snippet]:
            return [Snippet(f"line {i}.", i * 10.0, 10.0) for i in range(30)]

    class Transcripts:
        def find_transcript(self, languages: list[str]) -> Transcript:
            return Transcript()

    class FakeApi:
        def __init__(self, proxy_config: object = None) -> None:
            self.proxy_config = proxy_config

        def list(self, video_id: str) -> Transcripts:
            assert video_id == "dQw4w9WgXcQ"
            return Transcripts()

    async def no_title(url: str) -> str:
        return "A video"

    monkeypatch.setattr(youtube, "YouTubeTranscriptApi", FakeApi)
    monkeypatch.setattr(youtube, "_title", no_title)
    doc = asyncio.run(youtube.parse_youtube("https://youtu.be/dQw4w9WgXcQ"))
    assert doc.title == "A video"
    assert doc.duration_ms == 300_000
    assert doc.metadata == {"video_id": "dQw4w9WgXcQ", "language": "en"}
    chunks = chunk_document(doc).chunks
    assert chunks[0].locator["start_ms"] == 0
    assert all(60_000 <= c.locator["end_ms"] - c.locator["start_ms"] <= 90_000 for c in chunks[:-1])


def test_youtube_ip_block_has_a_clear_message(monkeypatch: pytest.MonkeyPatch) -> None:
    from youtube_transcript_api import IpBlocked

    from app.rag.parsing import youtube

    class BlockedApi:
        def __init__(self, proxy_config: object = None) -> None:
            pass

        def list(self, video_id: str) -> None:
            raise IpBlocked(video_id)

    monkeypatch.setattr(youtube, "YouTubeTranscriptApi", BlockedApi)
    with pytest.raises(ParseError, match="blocking transcript requests"):
        youtube._fetch_transcript("dQw4w9WgXcQ")


def test_markdown_emphasis_is_removed_from_headings() -> None:
    doc = parse_text("# *Black Clover*\n\n## The **manga** and _anime_\n\nText.", markdown=True)
    assert [s.text for s in doc.segments if s.is_heading] == ["Black Clover", "The manga and anime"]
    assert doc.title == "Black Clover"
