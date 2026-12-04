from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Role
from tests.conftest import (
    ALICE,
    BOB,
    CAROL,
    DAVE,
    FakeEmailSender,
    FakeUser,
    TokenFactory,
    add_member,
    create_workspace,
)


async def _setup(client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession) -> tuple[str, str]:
    wid = await create_workspace(client, tokens, ALICE)
    await add_member(db, wid, BOB, Role.editor)
    await add_member(db, wid, CAROL, Role.viewer)
    resp = await client.post(
        f"/workspaces/{wid}/pages", json={"title": "Roadmap"}, headers=tokens.headers(ALICE)
    )
    return wid, resp.json()["id"]


async def _comment(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, pid: str, user: FakeUser, **body: Any
) -> httpx.Response:
    return await client.post(
        f"/workspaces/{wid}/pages/{pid}/comments", json=body, headers=tokens.headers(user)
    )


async def _notifications(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, user: FakeUser
) -> list[Any]:
    data: list[Any] = (
        await client.get(f"/workspaces/{wid}/notifications", headers=tokens.headers(user))
    ).json()
    return data


async def test_threads_replies_and_notifications(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession, emails: FakeEmailSender
) -> None:
    wid, pid = await _setup(client, tokens, db)

    # Bob comments on text in Alice's page: Alice is notified.
    resp = await _comment(
        client, tokens, wid, pid, BOB, body="Is this date right?", anchor="thread-abc123", quote="Ship in May"
    )
    assert resp.status_code == 201, resp.text
    thread = resp.json()
    assert thread["author"]["name"] == "Bob" and thread["anchor"] == "thread-abc123"
    [note] = await _notifications(client, tokens, wid, ALICE)
    assert note["kind"] == "comment" and note["actor"]["name"] == "Bob"
    assert note["data"] == {
        "page_title": "Roadmap",
        "snippet": "Is this date right?",
        "thread_id": thread["id"],
    }
    assert await _notifications(client, tokens, wid, BOB) == []  # not for your own comment

    # Alice replies and mentions Carol: Bob gets a reply notification, Carol a mention and an email.
    resp = await _comment(
        client,
        tokens,
        wid,
        pid,
        ALICE,
        body="Yes. @Carol can confirm?",
        parent_id=thread["id"],
        mentions=[CAROL.id],
    )
    assert resp.status_code == 201 and resp.json()["mentions"] == [CAROL.id]
    assert [n["kind"] for n in await _notifications(client, tokens, wid, BOB)] == ["reply"]
    assert [n["kind"] for n in await _notifications(client, tokens, wid, CAROL)] == ["mention"]
    assert [e.to for e in emails.sent] == [CAROL.email]
    assert f"/w/{wid}/pages/{pid}?comment={thread['id']}" in emails.sent[0].text

    # Carol (a viewer) can reply but can't anchor a comment to text.
    assert (
        await _comment(client, tokens, wid, pid, CAROL, body="Confirmed", parent_id=thread["id"])
    ).status_code == 201
    resp = await _comment(client, tokens, wid, pid, CAROL, body="Hmm", anchor="thread-zzz999")
    assert resp.status_code == 403
    assert (await _comment(client, tokens, wid, pid, CAROL, body="Page-level note")).status_code == 201

    listed = (await client.get(f"/workspaces/{wid}/pages/{pid}/comments", headers=tokens.headers(BOB))).json()
    assert [c["body"] for c in listed] == [
        "Is this date right?",
        "Yes. @Carol can confirm?",
        "Confirmed",
        "Page-level note",
    ]

    # Replies can't nest.
    reply_id = listed[1]["id"]
    resp = await _comment(client, tokens, wid, pid, BOB, body="Nested", parent_id=reply_id)
    assert resp.status_code == 400 and resp.json()["error"]["code"] == "invalid_parent"


async def test_resolve_edit_delete_and_unread(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid, pid = await _setup(client, tokens, db)
    base = f"/workspaces/{wid}/pages/{pid}/comments"
    thread = (await _comment(client, tokens, wid, pid, BOB, body="Typo here")).json()

    resp = await client.post(
        f"{base}/{thread['id']}/resolve", json={"resolved": True}, headers=tokens.headers(ALICE)
    )
    assert resp.json()["resolved_at"] is not None and resp.json()["resolved_by"] == ALICE.id
    # A reply reopens it.
    await _comment(client, tokens, wid, pid, ALICE, body="Actually, one more", parent_id=thread["id"])
    listed = (await client.get(base, headers=tokens.headers(ALICE))).json()
    assert listed[0]["resolved_at"] is None

    # Only the author edits; editing to add a mention notifies only the newly mentioned.
    other = await client.patch(f"{base}/{thread['id']}", json={"body": "x"}, headers=tokens.headers(ALICE))
    assert other.status_code == 403
    edited = await client.patch(
        f"{base}/{thread['id']}",
        json={"body": "Typo here, cc Carol", "mentions": [CAROL.id]},
        headers=tokens.headers(BOB),
    )
    assert edited.json()["edited_at"] is not None
    assert [n["kind"] for n in await _notifications(client, tokens, wid, CAROL)] == ["mention"]

    # Unread count and marking read.
    h = tokens.headers(ALICE)
    assert (await client.get(f"/workspaces/{wid}/notifications/unread-count", headers=h)).json() == {
        "unread": 1
    }
    await client.post(f"/workspaces/{wid}/notifications/read", json={}, headers=h)
    assert (await client.get(f"/workspaces/{wid}/notifications/unread-count", headers=h)).json() == {
        "unread": 0
    }
    assert (
        await client.get(f"/workspaces/{wid}/notifications", params={"unread_only": True}, headers=h)
    ).json() == []

    # Admins (Alice owns the workspace) can delete anyone's comment; deleting a thread deletes its replies.
    assert (await client.delete(f"{base}/{thread['id']}", headers=tokens.headers(CAROL))).status_code == 403
    assert (await client.delete(f"{base}/{thread['id']}", headers=h)).status_code == 204
    assert (await client.get(base, headers=h)).json() == []


async def test_mentions_respect_private_pages_and_membership(
    client: httpx.AsyncClient, tokens: TokenFactory, db: AsyncSession
) -> None:
    wid, pid = await _setup(client, tokens, db)
    await client.put(
        f"/workspaces/{wid}/pages/{pid}/sharing",
        json={"visibility": "private"},
        headers=tokens.headers(ALICE),
    )
    # Bob can't see the private page, so he can't be mentioned on it; Dave isn't a member.
    resp = await _comment(client, tokens, wid, pid, ALICE, body="Note to self", mentions=[BOB.id, DAVE.id])
    assert resp.status_code == 201 and resp.json()["mentions"] == []
    assert await _notifications(client, tokens, wid, BOB) == []
    # And Bob can't read or add comments there.
    assert (
        await client.get(f"/workspaces/{wid}/pages/{pid}/comments", headers=tokens.headers(BOB))
    ).status_code == 404
    assert (await _comment(client, tokens, wid, pid, BOB, body="hi")).status_code == 404
