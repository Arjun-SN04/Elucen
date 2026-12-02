import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import Role
from app.llm.services import AIServices
from app.rag.parsing.media import FakePageReader, FakeTranscriber
from app.services.ingestion import IngestionDeps, ingest
from tests.conftest import ALICE, BOB, CAROL, FakeStorage, TokenFactory, add_member, create_workspace
from tests.helpers import make_pdf


async def upload(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    wid: str,
    data: bytes,
    filename: str = "guide.pdf",
    user: Any = ALICE,
) -> dict[str, Any]:
    ticket = await client.post(
        f"/workspaces/{wid}/sources/upload-url",
        json={"filename": filename, "size_bytes": len(data)},
        headers=tokens.headers(user),
    )
    assert ticket.status_code == 200, ticket.text
    body = ticket.json()
    storage.objects[body["storage_key"]] = data
    created = await client.post(
        f"/workspaces/{wid}/sources",
        json={"kind": "file", "storage_key": body["storage_key"], "filename": filename},
        headers=tokens.headers(user),
    )
    assert created.status_code == 201, created.text
    source: dict[str, Any] = created.json()
    return source


async def process(
    sessionmaker: async_sessionmaker[AsyncSession],
    storage: FakeStorage,
    ai: AIServices,
    events: MemoryEventBus,
    jobs: RecordingJobQueue,
) -> None:
    """Run the queued ingestion jobs, as the worker would."""
    deps = IngestionDeps(
        sessionmaker=sessionmaker,
        storage=storage,
        embedder=ai.embedder,
        fast_chat=ai.fast,
        events=events,
        max_upload_bytes=50 * 1024 * 1024,
        transcriber=FakeTranscriber(),
        page_reader=FakePageReader(),
    )
    while jobs.ingest:
        await ingest(deps, jobs.ingest.pop(0))


async def test_upload_register_and_process_a_pdf(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    ticket = await client.post(
        f"/workspaces/{wid}/sources/upload-url",
        json={"filename": "My Guide.pdf", "size_bytes": 1234},
        headers=tokens.headers(ALICE),
    )
    assert ticket.status_code == 200
    body = ticket.json()
    assert body["storage_key"].startswith(f"workspaces/{wid}/uploads/")
    assert body["storage_key"].endswith("/My-Guide.pdf")
    assert body["headers"] == {"Content-Type": "application/pdf"}
    assert "length=1234" in body["upload_url"]

    source = await upload(client, tokens, storage, wid, make_pdf(pages=3), filename="My_Guide.pdf")
    assert source["status"] == "pending"
    assert source["title"] == "My Guide"
    assert source["type"] == "pdf"
    assert jobs.ingest == [uuid.UUID(source["id"])]

    await process(sessionmaker, storage, ai, events, jobs)
    detail = (
        await client.get(f"/workspaces/{wid}/sources/{source['id']}", headers=tokens.headers(ALICE))
    ).json()
    assert detail["status"] == "ready"
    assert detail["page_count"] == 3
    assert detail["chunk_count"] >= 1
    assert "title_locked" not in detail["metadata"]

    chunks = (
        await client.get(f"/workspaces/{wid}/sources/{source['id']}/chunks", headers=tokens.headers(ALICE))
    ).json()
    assert len(chunks["items"]) == detail["chunk_count"]
    text = (
        await client.get(f"/workspaces/{wid}/sources/{source['id']}/text", headers=tokens.headers(ALICE))
    ).json()
    first = chunks["items"][0]
    assert text["text"][first["locator"]["char_start"] : first["locator"]["char_end"]] == first["content"]
    file_url = await client.get(
        f"/workspaces/{wid}/sources/{source['id']}/file-url", headers=tokens.headers(ALICE)
    )
    assert file_url.status_code == 200 and file_url.json()["url"].startswith("http://storage.test/")

    suggestions = (
        await client.get(f"/workspaces/{wid}/suggested-questions", headers=tokens.headers(ALICE))
    ).json()
    assert suggestions["items"] and suggestions["items"][0]["source_id"] == source["id"]


@pytest.mark.parametrize(
    ("filename", "size", "code"),
    [
        ("photo.png", 100, "unsupported_file"),
        ("script.html", 100, "unsupported_file"),
        ("big.pdf", 51 * 1024 * 1024, "file_too_large"),
    ],
)
async def test_upload_url_validation(
    client: httpx.AsyncClient, tokens: TokenFactory, filename: str, size: int, code: str
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    resp = await client.post(
        f"/workspaces/{wid}/sources/upload-url",
        json={"filename": filename, "size_bytes": size},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code in {400, 413}
    assert resp.json()["error"]["code"] == code


async def test_register_rejects_keys_from_other_workspaces_and_missing_uploads(
    client: httpx.AsyncClient, tokens: TokenFactory, storage: FakeStorage
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    other = await create_workspace(client, tokens, BOB)
    foreign_key = f"workspaces/{other}/uploads/x/guide.pdf"
    storage.objects[foreign_key] = make_pdf(1)
    resp = await client.post(
        f"/workspaces/{wid}/sources",
        json={"kind": "file", "storage_key": foreign_key, "filename": "guide.pdf"},
        headers=tokens.headers(ALICE),
    )
    assert resp.json()["error"]["code"] == "invalid_upload"
    resp = await client.post(
        f"/workspaces/{wid}/sources",
        json={"kind": "file", "storage_key": f"workspaces/{wid}/uploads/missing/a.pdf", "filename": "a.pdf"},
        headers=tokens.headers(ALICE),
    )
    assert resp.json()["error"]["code"] == "upload_missing"


async def test_register_links(
    client: httpx.AsyncClient, tokens: TokenFactory, jobs: RecordingJobQueue
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    video = await client.post(
        f"/workspaces/{wid}/sources",
        json={"kind": "link", "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
        headers=tokens.headers(ALICE),
    )
    assert video.status_code == 201 and video.json()["type"] == "youtube"
    page = await client.post(
        f"/workspaces/{wid}/sources",
        json={"kind": "link", "url": "https://example.com/article", "title": "An article"},
        headers=tokens.headers(ALICE),
    )
    assert page.status_code == 201
    assert page.json()["type"] == "url" and page.json()["title"] == "An article"
    assert len(jobs.ingest) == 2

    duplicate = await client.post(
        f"/workspaces/{wid}/sources",
        json={"kind": "link", "url": "https://example.com/article"},
        headers=tokens.headers(ALICE),
    )
    assert duplicate.status_code == 409
    private = await client.post(
        f"/workspaces/{wid}/sources",
        json={"kind": "link", "url": "http://127.0.0.1:8000/internal"},
        headers=tokens.headers(ALICE),
    )
    assert private.status_code == 400 and private.json()["error"]["code"] == "invalid_url"


async def test_list_delete_and_retry(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    good = await upload(client, tokens, storage, wid, make_pdf(pages=2), filename="good.pdf")
    bad = await upload(client, tokens, storage, wid, b"not a pdf at all", filename="bad.pdf")
    await process(sessionmaker, storage, ai, events, jobs)

    listed = (await client.get(f"/workspaces/{wid}/sources", headers=tokens.headers(ALICE))).json()
    assert [s["id"] for s in listed["items"]] == [bad["id"], good["id"]]  # newest first
    failed = (
        await client.get(f"/workspaces/{wid}/sources?status=failed", headers=tokens.headers(ALICE))
    ).json()
    assert [s["id"] for s in failed["items"]] == [bad["id"]]
    assert failed["items"][0]["error"]

    page_one = (await client.get(f"/workspaces/{wid}/sources?limit=1", headers=tokens.headers(ALICE))).json()
    assert page_one["next_cursor"]
    page_two = (
        await client.get(
            f"/workspaces/{wid}/sources?limit=1&cursor={page_one['next_cursor']}",
            headers=tokens.headers(ALICE),
        )
    ).json()
    assert [s["id"] for s in page_two["items"]] == [good["id"]]

    retry = await client.post(f"/workspaces/{wid}/sources/{bad['id']}/retry", headers=tokens.headers(ALICE))
    assert retry.status_code == 200 and retry.json()["status"] == "pending"
    assert jobs.ingest == [uuid.UUID(bad["id"])]
    not_failed = await client.post(
        f"/workspaces/{wid}/sources/{good['id']}/retry", headers=tokens.headers(ALICE)
    )
    assert not_failed.status_code == 409

    deleted = await client.delete(f"/workspaces/{wid}/sources/{good['id']}", headers=tokens.headers(ALICE))
    assert deleted.status_code == 204
    assert storage.deleted
    gone = await client.get(f"/workspaces/{wid}/sources/{good['id']}", headers=tokens.headers(ALICE))
    assert gone.status_code == 404
    listed = (await client.get(f"/workspaces/{wid}/sources", headers=tokens.headers(ALICE))).json()
    assert good["id"] not in [s["id"] for s in listed["items"]]


async def test_viewers_can_read_but_not_change_sources(
    client: httpx.AsyncClient, tokens: TokenFactory, storage: FakeStorage, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.viewer)
    source = await upload(client, tokens, storage, wid, make_pdf(1))
    assert (await client.get(f"/workspaces/{wid}/sources", headers=tokens.headers(BOB))).status_code == 200
    assert (
        await client.get(f"/workspaces/{wid}/sources/{source['id']}", headers=tokens.headers(BOB))
    ).status_code == 200
    for method, path, body in [
        ("POST", "/sources/upload-url", {"filename": "a.pdf", "size_bytes": 10}),
        ("POST", "/sources", {"kind": "link", "url": "https://example.com"}),
        ("DELETE", f"/sources/{source['id']}", None),
        ("POST", f"/sources/{source['id']}/retry", None),
    ]:
        resp = await client.request(
            method, f"/workspaces/{wid}{path}", json=body, headers=tokens.headers(BOB)
        )
        assert resp.status_code == 403, (method, path)


async def test_editors_can_add_sources(
    client: httpx.AsyncClient, tokens: TokenFactory, storage: FakeStorage, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)
    source = await upload(client, tokens, storage, wid, make_pdf(1), user=BOB)
    assert source["created_by"] == BOB.id


async def test_sources_are_isolated_between_workspaces(
    client: httpx.AsyncClient, tokens: TokenFactory, storage: FakeStorage
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    source = await upload(client, tokens, storage, wid, make_pdf(1))
    sid = source["id"]
    carol_wid = await create_workspace(client, tokens, CAROL)

    # Carol isn't a member of Alice's workspace: every source route is a 404.
    for method, path in [
        ("GET", f"/workspaces/{wid}/sources"),
        ("GET", f"/workspaces/{wid}/sources/{sid}"),
        ("GET", f"/workspaces/{wid}/sources/{sid}/chunks"),
        ("GET", f"/workspaces/{wid}/sources/{sid}/text"),
        ("GET", f"/workspaces/{wid}/sources/{sid}/file-url"),
        ("GET", f"/workspaces/{wid}/suggested-questions"),
        ("GET", f"/workspaces/{wid}/events"),
        ("DELETE", f"/workspaces/{wid}/sources/{sid}"),
        ("POST", f"/workspaces/{wid}/sources/{sid}/retry"),
    ]:
        resp = await client.request(method, path, headers=tokens.headers(CAROL))
        assert resp.status_code == 404, (method, path)

    # Using her own workspace id with Alice's source id doesn't work either.
    for path in (
        f"/sources/{sid}",
        f"/sources/{sid}/chunks",
        f"/sources/{sid}/text",
        f"/sources/{sid}/file-url",
    ):
        resp = await client.get(f"/workspaces/{carol_wid}{path}", headers=tokens.headers(CAROL))
        assert resp.status_code == 404, path
    resp = await client.delete(f"/workspaces/{carol_wid}/sources/{sid}", headers=tokens.headers(CAROL))
    assert resp.status_code == 404
    still_there = await client.get(f"/workspaces/{wid}/sources/{sid}", headers=tokens.headers(ALICE))
    assert still_there.status_code == 200


async def test_sources_need_authentication(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    assert (await client.get(f"/workspaces/{wid}/sources")).status_code == 401


async def test_events_stream_relays_progress(events: MemoryEventBus, monkeypatch: pytest.MonkeyPatch) -> None:
    """The SSE route subscribes to the workspace channel and forwards each event."""
    from app.core.deps import WorkspaceContext
    from app.core.security import AuthUser
    from app.db.models import Workspace
    from app.routers import sources as sources_router
    from app.routers.sources import stream_events

    monkeypatch.setattr(sources_router, "EVENTS_POLL_SECONDS", 0.05)

    workspace = Workspace(id=uuid.uuid4(), name="W", slug="w", owner_id="u")
    ctx = WorkspaceContext(
        user=AuthUser(id="u", email="u@example.com"), workspace=workspace, role=Role.viewer
    )

    class _Request:
        def __init__(self) -> None:
            self.calls = 0

        async def is_disconnected(self) -> bool:
            self.calls += 1
            return self.calls > 2

    stream = stream_events(ctx, events, _Request())  # type: ignore[arg-type]
    ready = await anext(stream)
    assert ready.event == "ready"
    await events.publish(
        workspace.id, {"type": "source", "source_id": "s1", "status": "processing", "progress": 40}
    )
    await events.publish(uuid.uuid4(), {"type": "source", "source_id": "other-workspace"})
    progress = await anext(stream)
    assert progress.event == "source" and progress.data["progress"] == 40
    remaining = [e async for e in stream]
    assert all(e.data.get("source_id") != "other-workspace" for e in remaining)
