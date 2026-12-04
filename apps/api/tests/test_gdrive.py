"""Google Drive import: export of Google formats, downloads, limits, access and token handling."""

import json

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.jobs import RecordingJobQueue
from app.db.models import Role
from app.services import gdrive
from tests.conftest import ALICE, BOB, FakeStorage, TokenFactory, add_member, create_workspace
from tests.helpers import make_docx, make_pdf

TOKEN = "ya29.picker-token"
DOCX = make_docx()
PDF = make_pdf(pages=1)
FILES: dict[str, dict[str, str]] = {
    "docAAAAAAAAAA": {"name": "Meeting notes", "mimeType": "application/vnd.google-apps.document"},
    "pdfBBBBBBBBBB": {"name": "Contract.pdf", "mimeType": "application/pdf"},
    "noextCCCCCCCC": {"name": "Scan", "mimeType": "application/pdf"},
    "zipDDDDDDDDDD": {"name": "Archive.zip", "mimeType": "application/zip"},
    "formEEEEEEEEE": {"name": "Survey", "mimeType": "application/vnd.google-apps.form"},
    "bigFFFFFFFFFF": {"name": "Huge.pdf", "mimeType": "application/pdf"},
    "goneGGGGGGGGG": {"name": "Gone.pdf", "mimeType": "application/pdf"},
}


class FakeDrive:
    def __init__(self, *, expire_after: int | None = None) -> None:
        self.requests: list[httpx.Request] = []
        self._expire_after = expire_after

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.headers.get("Authorization") != f"Bearer {TOKEN}" or (
            self._expire_after is not None and len(self.requests) > self._expire_after
        ):
            return httpx.Response(401, json={"error": {"code": 401}})
        assert request.url.host == "www.googleapis.com"
        parts = request.url.path.split("/")  # /drive/v3/files/{id}[/export]
        file_id = parts[4]
        if file_id.startswith("gone"):
            return httpx.Response(404)
        meta = FILES[file_id]
        if parts[-1] == "export":
            assert request.url.params["mimeType"].endswith("wordprocessingml.document")
            return httpx.Response(200, content=DOCX)
        if request.url.params.get("alt") == "media":
            return httpx.Response(
                200, content=b"%PDF" + b"0" * (2 * 1024 * 1024) if file_id.startswith("big") else PDF
            )
        return httpx.Response(200, content=json.dumps({"id": file_id, **meta}))


@pytest.fixture
def drive(monkeypatch: pytest.MonkeyPatch) -> FakeDrive:
    fake = FakeDrive()
    monkeypatch.setattr(gdrive, "new_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake)))
    return fake


@pytest.mark.parametrize("settings_overrides", [{"max_upload_mb": 1}])
async def test_imports_picked_files(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    drive: FakeDrive,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    resp = await client.post(
        f"/workspaces/{wid}/sources/google-drive",
        json={"access_token": TOKEN, "file_ids": list(FILES)},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    by_title = {s["title"]: s for s in body["sources"]}
    assert set(by_title) == {"Meeting notes", "Contract", "Scan"}
    assert by_title["Meeting notes"]["type"] == "docx"
    assert by_title["Scan"]["type"] == "pdf"
    assert len(jobs.ingest) == 3
    stored = sorted(storage.objects.items())
    assert any(k.endswith("/Meeting-notes.docx") and v == DOCX for k, v in stored)
    errors = {f["file_id"]: f["error"] for f in body["failed"]}
    assert set(errors) == {"zipDDDDDDDDDD", "formEEEEEEEEE", "bigFFFFFFFFFF", "goneGGGGGGGGG"}
    assert "Upload a PDF" in errors["zipDDDDDDDDDD"]
    assert "Google Docs, Sheets and Slides" in errors["formEEEEEEEEE"]
    assert "1 MB limit" in errors["bigFFFFFFFFFF"]
    assert "access" in errors["goneGGGGGGGGG"]
    # Only Google's API was called, with the user's token, and nothing kept it.
    assert {r.url.host for r in drive.requests} == {"www.googleapis.com"}


async def test_expired_token(client: httpx.AsyncClient, tokens: TokenFactory, drive: FakeDrive) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    resp = await client.post(
        f"/workspaces/{wid}/sources/google-drive",
        json={"access_token": "ya29.expired-token", "file_ids": ["pdfBBBBBBBBBB"]},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "google_drive_auth"


async def test_token_expiring_midway_keeps_earlier_files(
    client: httpx.AsyncClient, tokens: TokenFactory, monkeypatch: pytest.MonkeyPatch, jobs: RecordingJobQueue
) -> None:
    fake = FakeDrive(expire_after=2)  # metadata + download of the first file, then 401
    monkeypatch.setattr(gdrive, "new_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake)))
    wid = await create_workspace(client, tokens, ALICE)
    resp = await client.post(
        f"/workspaces/{wid}/sources/google-drive",
        json={"access_token": TOKEN, "file_ids": ["pdfBBBBBBBBBB", "noextCCCCCCCC", "docAAAAAAAAAA"]},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201, resp.text
    assert [s["title"] for s in resp.json()["sources"]] == ["Contract"]
    assert [f["file_id"] for f in resp.json()["failed"]] == ["noextCCCCCCCC", "docAAAAAAAAAA"]
    assert len(jobs.ingest) == 1


async def test_viewers_and_bad_ids_are_refused(
    client: httpx.AsyncClient, tokens: TokenFactory, drive: FakeDrive, db: AsyncSession
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.viewer)
    resp = await client.post(
        f"/workspaces/{wid}/sources/google-drive",
        json={"access_token": TOKEN, "file_ids": ["pdfBBBBBBBBBB"]},
        headers=tokens.headers(BOB),
    )
    assert resp.status_code == 403
    resp = await client.post(
        f"/workspaces/{wid}/sources/google-drive",
        json={"access_token": TOKEN, "file_ids": ["../../etc/passwd"]},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201
    assert resp.json()["failed"][0]["error"] == "This isn't a Google Drive file id."
    assert drive.requests == []
