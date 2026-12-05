"""Admin analytics: questions over time, most-cited sources, unanswered questions."""

from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Role
from tests.conftest import ALICE, BOB, CAROL, TokenFactory, add_member, create_workspace
from tests.test_chat_api import (
    _ask,
    _new_conversation,
    ready_workspace,  # noqa: F401  (fixture)
)


async def test_analytics_counts_questions_sources_and_gaps(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    ready_workspace: dict[str, Any],  # noqa: F811
    db: AsyncSession,
) -> None:
    wid = ready_workspace["wid"]
    await add_member(db, wid, BOB, Role.editor)
    mine = await _new_conversation(client, tokens, wid)
    await _ask(client, tokens, wid, mine["id"], "Which page mentions Marker007?")
    await _ask(client, tokens, wid, mine["id"], "What is the capital of Atlantis?")
    theirs = await _new_conversation(client, tokens, wid, user=BOB)
    events = await _ask(client, tokens, wid, theirs["id"], "Which page mentions Marker003?", user=BOB)
    answer_id = dict(events)["done"]["message_id"]
    resp = await client.post(
        f"/workspaces/{wid}/messages/{answer_id}/feedback",
        json={"feedback": "down"},
        headers=tokens.headers(BOB),
    )
    assert resp.status_code == 200

    data = (await client.get(f"/workspaces/{wid}/analytics?days=7", headers=tokens.headers(ALICE))).json()
    assert data["days"] == 7 and len(data["per_day"]) == 7
    assert data["per_day"][-1] == {"day": datetime.now(UTC).date().isoformat(), "questions": 3}
    assert data["questions"] == 3 and data["conversations"] == 2 and data["askers"] == 2
    assert data["answers"] == 3 and data["thumbs_down"] == 1 and data["avg_latency_ms"] is not None
    top = data["top_sources"][0]
    assert top["source_id"] == ready_workspace["pdf"] and top["answers"] == 2 and top["title"]
    reasons = {u["question"]: u["reason"] for u in data["unanswered"]}
    assert reasons == {
        "What is the capital of Atlantis?": "not_found",
        "Which page mentions Marker003?": "thumbs_down",
    }
    assert data["unanswered_count"] == 2

    # Admins only, and only their own workspace.
    assert (await client.get(f"/workspaces/{wid}/analytics", headers=tokens.headers(BOB))).status_code == 403
    other = await create_workspace(client, tokens, CAROL)
    empty = (await client.get(f"/workspaces/{other}/analytics", headers=tokens.headers(CAROL))).json()
    assert empty["questions"] == 0 and empty["top_sources"] == [] and empty["unanswered"] == []
