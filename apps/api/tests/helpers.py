"""Test helpers: generated documents and an SSE parser."""

import io
import json
from typing import Any

import docx
import pymupdf

LOREM = (
    "Photosynthesis converts light energy into chemical energy stored in glucose. "
    "Chlorophyll in the chloroplasts absorbs mostly blue and red light. "
    "The light-dependent reactions happen in the thylakoid membranes and produce ATP and NADPH. "
    "The Calvin cycle in the stroma uses that energy to fix carbon dioxide into sugars. "
)


def page_text(page: int) -> str:
    return f"This is page {page} of the field guide. Marker{page:03d} appears only here. " + LOREM * 3


def make_pdf(pages: int = 3, *, title: str = "Field Guide", with_headings: bool = True) -> bytes:
    """A text PDF; page N contains the unique word MarkerNNN. Page 1 starts with a large heading."""
    doc = pymupdf.open()
    for number in range(1, pages + 1):
        page = doc.new_page()
        y = 72
        if with_headings and number in {1, max(2, pages // 2)}:
            heading = title if number == 1 else "Second Part"
            page.insert_text((72, y), heading, fontsize=20)
            y += 36
        box = pymupdf.Rect(72, y, page.rect.width - 72, page.rect.height - 72)
        page.insert_textbox(box, page_text(number), fontsize=11)
    doc.set_metadata({"title": ""})
    data: bytes = doc.tobytes()
    doc.close()
    return data


def make_docx() -> bytes:
    document = docx.Document()
    document.add_heading("Quarterly Report", level=1)
    document.add_paragraph("Revenue grew by 12 percent compared with the previous quarter.")
    document.add_heading("Costs", level=2)
    document.add_paragraph("Operating costs fell because of lower cloud spending.")
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Region"
    table.cell(0, 1).text = "Revenue"
    table.cell(1, 0).text = "Europe"
    table.cell(1, 1).text = "4.2M"
    document.add_heading("Outlook", level=1)
    document.add_paragraph("Next quarter we expect steady growth.")
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def parse_sse(body: str) -> list[tuple[str, Any]]:
    """[(event, data)] from a text/event-stream body; comments (keep-alives) are skipped."""
    events: list[tuple[str, Any]] = []
    for block in body.replace("\r\n", "\n").split("\n\n"):
        name, data_lines = "message", []
        for line in block.split("\n"):
            if line.startswith("event:"):
                name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].lstrip())
        if data_lines:
            events.append((name, json.loads("\n".join(data_lines))))
    return events
