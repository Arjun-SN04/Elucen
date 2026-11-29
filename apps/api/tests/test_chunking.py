import itertools

from app.rag.chunking import (
    MAX_TOKENS,
    MIN_TOKENS,
    TRANSCRIPT_MAX_MS,
    TRANSCRIPT_MIN_MS,
    chunk_document,
    embedding_text,
)
from app.rag.tokens import count_tokens
from app.rag.types import ParsedDocument, Segment

SENTENCE = "The quick brown fox jumps over the lazy dog near the quiet river bank. "


def _paragraph(n: int, words: int = 120) -> str:
    return f"Paragraph {n}. " + " ".join(SENTENCE.split()[i % 14] for i in range(words)) + "."


def _doc(paragraphs: int, *, pages_every: int | None = None) -> ParsedDocument:
    segments = []
    for i in range(paragraphs):
        page = (i // pages_every) + 1 if pages_every else None
        segments.append(Segment(text=_paragraph(i), page=page, heading_path=("Intro",)))
    return ParsedDocument(
        segments=[
            Segment(text="Intro", page=1 if pages_every else None, heading_path=("Intro",), is_heading=True),
            *segments,
        ]
    )


def test_chunks_are_contiguous_slices_of_the_full_text() -> None:
    result = chunk_document(_doc(40))
    assert result.chunks
    for chunk in result.chunks:
        loc = chunk.locator
        assert result.text[loc["char_start"] : loc["char_end"]] == chunk.content


def test_chunk_sizes_respect_the_limits() -> None:
    result = chunk_document(_doc(60))
    sizes = [c.token_count for c in result.chunks]
    assert max(sizes) <= MAX_TOKENS
    # All but the last chunk are reasonably full.
    assert all(size >= MIN_TOKENS * 0.6 for size in sizes[:-1])
    assert [c.ordinal for c in result.chunks] == list(range(len(result.chunks)))


def test_consecutive_chunks_overlap_by_about_fifteen_percent() -> None:
    chunks = chunk_document(_doc(60)).chunks
    assert len(chunks) >= 3
    for prev, nxt in itertools.pairwise(chunks):
        overlap = prev.locator["char_end"] - nxt.locator["char_start"]
        assert overlap > 0, "expected overlap"
        overlap_tokens = count_tokens(prev.content[len(prev.content) - overlap :])
        assert overlap_tokens <= 0.2 * prev.token_count


def test_chunk_spanning_pages_records_both() -> None:
    chunks = chunk_document(_doc(30, pages_every=2)).chunks
    spanning = [c for c in chunks if "page_end" in c.locator]
    assert spanning
    for chunk in spanning:
        assert chunk.locator["page_end"] > chunk.locator["page"]


def test_new_section_starts_a_new_chunk() -> None:
    segments = [Segment(text="Alpha", heading_path=("Alpha",), is_heading=True)]
    segments += [Segment(text=_paragraph(i), heading_path=("Alpha",)) for i in range(3)]
    segments += [Segment(text="Beta", heading_path=("Beta",), is_heading=True)]
    segments += [Segment(text=_paragraph(i), heading_path=("Beta",)) for i in range(3)]
    chunks = chunk_document(ParsedDocument(segments=segments)).chunks
    assert len(chunks) == 2
    assert chunks[0].locator["heading_path"] == ["Alpha"]
    assert chunks[1].content.startswith("Beta")
    assert chunks[1].locator["heading_path"] == ["Beta"]


def test_short_sections_stay_together() -> None:
    segments = []
    for name in ("A", "B", "C"):
        segments += [
            Segment(text=name, heading_path=(name,), is_heading=True),
            Segment(text="Short.", heading_path=(name,)),
        ]
    chunks = chunk_document(ParsedDocument(segments=segments)).chunks
    assert len(chunks) == 1


def test_very_long_paragraph_is_split() -> None:
    long_text = " ".join(_paragraph(i, words=60) for i in range(40))  # one segment, many tokens
    chunks = chunk_document(ParsedDocument(segments=[Segment(text=long_text, page=4)])).chunks
    assert len(chunks) > 1
    assert all(c.token_count <= MAX_TOKENS for c in chunks)
    assert all(c.locator["page"] == 4 for c in chunks)


def test_transcript_windows_are_60_to_90_seconds() -> None:
    segments = []
    for i in range(120):  # 10 minutes of 5-second captions
        ending = "." if i % 4 == 3 else ""
        segments.append(Segment(text=f"caption number {i}{ending}", start_ms=i * 5000, end_ms=(i + 1) * 5000))
    chunks = chunk_document(ParsedDocument(segments=segments)).chunks
    assert len(chunks) >= 6
    for chunk in chunks[:-1]:
        span = chunk.locator["end_ms"] - chunk.locator["start_ms"]
        assert TRANSCRIPT_MIN_MS <= span <= TRANSCRIPT_MAX_MS
    assert chunks[0].locator["start_ms"] == 0
    # Windows close at sentence ends when possible.
    assert all(c.content.endswith(".") for c in chunks[:-1])


def test_embedding_text_has_a_context_header() -> None:
    chunk = chunk_document(_doc(2)).chunks[0]
    text = embedding_text("Guide", chunk)
    assert text.startswith("Guide\nIntro\n\n")
    assert text.endswith(chunk.content)


def test_page_starts_map_offsets_to_pages() -> None:
    from app.rag.chunking import page_starts

    segments = [
        Segment(text="Page one text.", page=1),
        Segment(text="More on one.", page=1),
        Segment(text="Page three text.", page=3),  # page 2 has no text
    ]
    doc = ParsedDocument(segments=segments, page_count=3)
    result = chunk_document(doc)
    starts = page_starts(doc, [(0, 14), (16, 28), (30, 46)])
    assert starts == [0, 30, 30]
    assert result.page_starts == starts
    assert result.text[starts[2] :].startswith("Page three")
