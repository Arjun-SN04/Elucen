import io
import zipfile
from typing import Any

import httpx
import pymupdf
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import SourceType
from app.llm.services import AIServices
from app.rag.parsing.office import parse_csv, parse_epub, parse_pptx, parse_xlsx
from app.rag.parsing.sniff import detect_file_type
from tests.conftest import ALICE, FakeStorage, TokenFactory, create_workspace
from tests.helpers import parse_sse
from tests.test_sources_api import process, upload


def make_pptx() -> bytes:
    from pptx import Presentation

    deck = Presentation()
    for title, body in [("Roadmap", "Launch in March"), ("Risks", "Slidemarker789 is the main risk")]:
        slide = deck.slides.add_slide(deck.slide_layouts[1])
        slide.shapes.title.text = title
        slide.placeholders[1].text = body
    buf = io.BytesIO()
    deck.save(buf)
    return buf.getvalue()


def make_xlsx() -> bytes:
    from openpyxl import Workbook

    book = Workbook()
    sheet = book.active
    assert sheet is not None
    sheet.title = "Customers"
    sheet.append(["Name", "Plan", "Seats"])
    sheet.append(["Acme", "Team", 40])
    sheet.append(["Sheetmarker321 Ltd", "Pro", 12])
    buf = io.BytesIO()
    book.save(buf)
    return buf.getvalue()


def make_epub() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr(
            "META-INF/container.xml",
            '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
            '<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        )
        z.writestr(
            "OEBPS/content.opf",
            '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
            "<dc:title>The Test Book</dc:title></metadata>"
            '<manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest>'
            '<spine><itemref idref="c1"/></spine></package>',
        )
        z.writestr(
            "OEBPS/ch1.xhtml",
            "<html><body><h1>Chapter One</h1><p>It begins with Epubmarker654 by the sea.</p></body></html>",
        )
    return buf.getvalue()


def make_scanned_pdf() -> bytes:
    """A PDF whose only page is an image (no text layer), like a scan."""
    doc = pymupdf.open()
    page = doc.new_page()
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 40), False)
    pix.set_rect(pix.irect, (200, 200, 200))
    page.insert_image(pymupdf.Rect(50, 50, 250, 250), pixmap=pix)
    data: bytes = doc.tobytes()
    return data


MP3 = b"ID3\x04\x00\x00\x00\x00\x00\x00" + b"\xff\xfb\x90\x00" * 256


def test_parsers_extract_text() -> None:
    deck = parse_pptx(make_pptx())
    assert deck.page_count == 2
    assert any("Slidemarker789" in s.text and s.page == 2 for s in deck.segments)
    sheet = parse_xlsx(make_xlsx())
    assert any("Name: Sheetmarker321 Ltd; Plan: Pro; Seats: 12" in s.text for s in sheet.segments)
    table = parse_csv("city,population\nKochi,677000\n", name="cities")
    assert any("city: Kochi; population: 677000" in s.text for s in table.segments)
    book = parse_epub(make_epub())
    assert book.title == "The Test Book"
    assert any(s.is_heading and s.text == "Chapter One" for s in book.segments)


def test_sniffing_new_types() -> None:
    assert detect_file_type(make_pptx(), SourceType.pptx) == SourceType.pptx
    assert detect_file_type(make_xlsx(), SourceType.xlsx) == SourceType.xlsx
    assert detect_file_type(make_epub(), SourceType.epub) == SourceType.epub
    assert detect_file_type(b"a,b\n1,2\n", SourceType.csv) == SourceType.csv
    assert detect_file_type(MP3, SourceType.audio) == SourceType.audio
    mp4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64
    assert detect_file_type(mp4, SourceType.video) == SourceType.video
    assert detect_file_type(mp4, SourceType.audio) == SourceType.audio  # .m4a


@pytest.mark.parametrize(
    ("filename", "data", "marker", "type_"),
    [
        ("deck.pptx", make_pptx(), "Slidemarker789", "pptx"),
        ("customers.xlsx", make_xlsx(), "Sheetmarker321", "xlsx"),
        ("book.epub", make_epub(), "Epubmarker654", "epub"),
        ("talk.mp3", MP3, "Audiomarker123", "audio"),
        ("scan.pdf", make_scanned_pdf(), "Ocrmarker456", "pdf"),
    ],
)
async def test_new_types_are_ingested_and_cited(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    filename: str,
    data: bytes,
    marker: str,
    type_: str,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    source = await upload(client, tokens, storage, wid, data, filename=filename)
    assert source["type"] == type_
    await process(sessionmaker, storage, ai, events, jobs)
    ready: dict[str, Any] = (await client.get(f"/workspaces/{wid}/sources/{source['id']}", headers=h)).json()
    assert ready["status"] == "ready", ready.get("error")
    cid = (await client.post(f"/workspaces/{wid}/conversations", json={}, headers=h)).json()["id"]
    resp = await client.post(
        f"/workspaces/{wid}/conversations/{cid}/messages",
        json={"content": f"What about {marker}?"},
        headers=h,
    )
    citations = dict(parse_sse(resp.text))["citations"]["citations"]
    assert citations and citations[0]["source_id"] == source["id"]
    if type_ == "audio":
        assert "start_ms" in citations[0]["locator"]  # citations seek the recording
    if type_ == "pdf":
        assert citations[0]["locator"]["page"] == 1


async def test_media_size_limit(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    resp = await client.post(
        f"/workspaces/{wid}/sources/upload-url",
        json={"filename": "long.mp4", "size_bytes": 30 * 1024 * 1024},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 413
    assert "25 MB" in resp.json()["error"]["message"]
