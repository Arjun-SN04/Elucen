from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import Role
from app.llm.services import AIServices
from app.rag.types import ParsedDocument, Segment
from app.services import ingestion
from tests.conftest import ALICE, BOB, FakeStorage, TokenFactory, add_member, create_workspace
from tests.helpers import make_pdf
from tests.test_sources_api import process, upload


async def test_upload_gets_a_summary_and_can_be_renamed_and_tagged(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    pdf = await upload(client, tokens, storage, wid, make_pdf(pages=3), filename="guide.pdf")
    await process(sessionmaker, storage, ai, events, jobs)
    source = (await client.get(f"/workspaces/{wid}/sources/{pdf['id']}", headers=h)).json()
    assert source["status"] == "ready"
    assert source["summary"] and source["summary"].startswith("A document about")
    assert source["tags"] == []

    patched = await client.patch(
        f"/workspaces/{wid}/sources/{pdf['id']}",
        json={"title": "  Field guide  ", "tags": ["Research", "research", " Q3 "]},
        headers=h,
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["title"] == "Field guide"
    assert patched.json()["tags"] == ["research", "q3"]

    # Regenerating the summary works on ready sources.
    summarized = await client.post(f"/workspaces/{wid}/sources/{pdf['id']}/summary", headers=h)
    assert summarized.status_code == 200 and summarized.json()["summary"]

    too_many = await client.patch(
        f"/workspaces/{wid}/sources/{pdf['id']}", json={"tags": [f"t{i}" for i in range(11)]}, headers=h
    )
    assert too_many.status_code == 422


async def test_filter_by_tag_and_type_and_list_tags(
    client: httpx.AsyncClient, tokens: TokenFactory, storage: FakeStorage
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    a = await upload(client, tokens, storage, wid, make_pdf(pages=1, title="Alpha"), filename="a.pdf")
    b = await upload(client, tokens, storage, wid, make_pdf(pages=1, title="Beta"), filename="b.pdf")
    link = (
        await client.post(
            f"/workspaces/{wid}/sources", json={"kind": "link", "url": "https://example.com/x"}, headers=h
        )
    ).json()
    await client.patch(f"/workspaces/{wid}/sources/{a['id']}", json={"tags": ["legal", "2026"]}, headers=h)
    await client.patch(f"/workspaces/{wid}/sources/{b['id']}", json={"tags": ["legal"]}, headers=h)

    def ids(resp: httpx.Response) -> set[str]:
        return {s["id"] for s in resp.json()["items"]}

    legal = await client.get(f"/workspaces/{wid}/sources", params={"tag": "LEGAL"}, headers=h)
    assert ids(legal) == {a["id"], b["id"]}
    pdfs = await client.get(f"/workspaces/{wid}/sources", params={"type": "pdf"}, headers=h)
    assert ids(pdfs) == {a["id"], b["id"]}
    urls = await client.get(f"/workspaces/{wid}/sources", params={"type": "url"}, headers=h)
    assert ids(urls) == {link["id"]}
    both = await client.get(f"/workspaces/{wid}/sources", params={"tag": "2026", "type": "pdf"}, headers=h)
    assert ids(both) == {a["id"]}

    tags = (await client.get(f"/workspaces/{wid}/source-tags", headers=h)).json()
    assert tags == [{"tag": "legal", "count": 2}, {"tag": "2026", "count": 1}]


async def test_viewers_cannot_edit_or_refresh(
    client: httpx.AsyncClient, tokens: TokenFactory, storage: FakeStorage, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    pdf = await upload(client, tokens, storage, wid, make_pdf(pages=1), filename="a.pdf")
    await add_member(db, wid, BOB, Role.viewer)
    h = tokens.headers(BOB)
    assert (
        await client.patch(f"/workspaces/{wid}/sources/{pdf['id']}", json={"title": "x"}, headers=h)
    ).status_code == 403
    assert (await client.post(f"/workspaces/{wid}/sources/{pdf['id']}/refresh", headers=h)).status_code == 403


async def test_refresh_reindexes_changed_pages_and_skips_unchanged_ones(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    page: dict[str, Any] = {"text": "Version one of the page. It talks about Refreshtest001 in detail."}

    async def fake_parse_url(url: str) -> ParsedDocument:
        return ParsedDocument(segments=[Segment(text=page["text"])], title="Fetched title")

    monkeypatch.setattr(ingestion, "parse_url", fake_parse_url)
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    created = (
        await client.post(
            f"/workspaces/{wid}/sources", json={"kind": "link", "url": "https://example.com/page"}, headers=h
        )
    ).json()
    await process(sessionmaker, storage, ai, events, jobs)
    sid = created["id"]
    first = (await client.get(f"/workspaces/{wid}/sources/{sid}", headers=h)).json()
    assert first["status"] == "ready" and "fetched_at" in first["metadata"]

    # A renamed source keeps its title across re-fetches.
    await client.patch(f"/workspaces/{wid}/sources/{sid}", json={"title": "My page"}, headers=h)

    # Unchanged content: back to ready without re-embedding.
    refreshed = await client.post(f"/workspaces/{wid}/sources/{sid}/refresh", headers=h)
    assert refreshed.status_code == 200 and refreshed.json()["status"] == "pending"
    again = await client.post(f"/workspaces/{wid}/sources/{sid}/refresh", headers=h)
    assert again.status_code == 409  # already queued
    await process(sessionmaker, storage, ai, events, jobs)
    unchanged = (await client.get(f"/workspaces/{wid}/sources/{sid}", headers=h)).json()
    assert unchanged["status"] == "ready" and unchanged["title"] == "My page"
    assert any(e.get("message") == "Up to date" for _, e in events.published)

    # Changed content: re-indexed with the new text.
    page["text"] = "Version two. Now it mentions Refreshtest002 instead."
    await client.post(f"/workspaces/{wid}/sources/{sid}/refresh", headers=h)
    await process(sessionmaker, storage, ai, events, jobs)
    text = (await client.get(f"/workspaces/{wid}/sources/{sid}/text", headers=h)).json()["text"]
    assert "Refreshtest002" in text and "Refreshtest001" not in text
    final = (await client.get(f"/workspaces/{wid}/sources/{sid}", headers=h)).json()
    assert final["title"] == "My page"


async def test_files_cannot_be_refreshed(
    client: httpx.AsyncClient, tokens: TokenFactory, storage: FakeStorage
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    pdf = await upload(client, tokens, storage, wid, make_pdf(pages=1), filename="a.pdf")
    resp = await client.post(f"/workspaces/{wid}/sources/{pdf['id']}/refresh", headers=tokens.headers(ALICE))
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "not_refreshable"
