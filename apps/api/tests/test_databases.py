"""Databases: templates, properties, rows, views, filters, "ask your database" and AI columns."""

import uuid
from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.db.models import DbProperty, DbRow, UsageEvent, UsageKind
from app.llm.services import AIServices
from app.services.db_ai import FillDeps, run_fill
from app.services.db_query import date_range
from tests.conftest import ALICE, BOB, TokenFactory, create_workspace

TODAY = date(2026, 12, 3)  # a Thursday


def prop_id(db: dict[str, Any], name: str) -> str:
    return next(p["id"] for p in db["properties"] if p["name"] == name)


def option(db: dict[str, Any], prop: str, name: str) -> str:
    p = next(p for p in db["properties"] if p["name"] == prop)
    return next(o["id"] for o in p["config"]["options"] if o["name"] == name)


async def make_db(client: httpx.AsyncClient, tokens: TokenFactory, wid: str, **body: Any) -> dict[str, Any]:
    resp = await client.post(f"/workspaces/{wid}/databases", json=body, headers=tokens.headers(ALICE))
    assert resp.status_code == 201, resp.text
    data: dict[str, Any] = resp.json()
    return data


async def add_row(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, dbid: str, title: str, values: dict[str, Any]
) -> dict[str, Any]:
    resp = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/rows",
        json={"title": title, "values": values},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201, resp.text
    data: dict[str, Any] = resp.json()
    return data


async def query(
    client: httpx.AsyncClient, tokens: TokenFactory, wid: str, dbid: str, q: dict[str, Any]
) -> list[str]:
    resp = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/query",
        json={"query": q, "today": TODAY.isoformat()},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 200, resp.text
    return [r["title"] for r in resp.json()["rows"]]


def test_date_ranges() -> None:
    assert date_range("this_week", TODAY) == (date(2026, 11, 30), date(2026, 12, 6))
    assert date_range("next_week", TODAY) == (date(2026, 12, 7), date(2026, 12, 13))
    assert date_range("last_month", TODAY) == (date(2026, 11, 1), date(2026, 11, 30))
    assert date_range("next_month", date(2026, 1, 31)) == (date(2026, 2, 1), date(2026, 2, 28))


async def test_template_rows_values_and_tree(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    db = await make_db(client, tokens, wid, template="projects")
    dbid = db["page"]["id"]
    assert db["page"]["kind"] == "database" and db["page"]["title"] == "Project tracker"
    assert [v["type"] for v in db["views"]] == ["board", "table", "calendar"]
    assert db["views"][0]["config"]["group_by"] == prop_id(db, "Status")

    row = await add_row(
        client,
        tokens,
        wid,
        dbid,
        "Ship it",
        {prop_id(db, "Status"): "In progress", prop_id(db, "Effort"): "3"},
    )
    # Option names are stored as option ids; numbers as numbers.
    assert row["values"] == {
        prop_id(db, "Status"): option(db, "Status", "In progress"),
        prop_id(db, "Effort"): 3,
    }

    bad = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/rows",
        json={"title": "x", "values": {prop_id(db, "Status"): "Nope"}},
        headers=tokens.headers(ALICE),
    )
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "invalid_query"

    # Rows are pages: they open on their own, but stay out of the sidebar tree.
    page = await client.get(f"/workspaces/{wid}/pages/{row['id']}", headers=tokens.headers(ALICE))
    assert page.status_code == 200 and page.json()["kind"] == "database_row"
    tree = (await client.get(f"/workspaces/{wid}/pages", headers=tokens.headers(ALICE))).json()
    assert [p["id"] for p in tree] == [dbid]
    # Plain pages can't be put inside a database.
    inside = await client.post(
        f"/workspaces/{wid}/pages", json={"parent_id": dbid}, headers=tokens.headers(ALICE)
    )
    assert inside.status_code == 400

    # Editing a value merges; null clears.
    resp = await client.patch(
        f"/workspaces/{wid}/databases/{dbid}/rows/{row['id']}",
        json={"values": {prop_id(db, "Effort"): None, prop_id(db, "Done"): True}},
        headers=tokens.headers(ALICE),
    )
    assert resp.json()["values"] == {
        prop_id(db, "Status"): option(db, "Status", "In progress"),
        prop_id(db, "Done"): True,
    }

    # Deleting moves the row to the trash.
    gone = await client.delete(
        f"/workspaces/{wid}/databases/{dbid}/rows/{row['id']}", headers=tokens.headers(ALICE)
    )
    assert gone.status_code == 204
    assert await query(client, tokens, wid, dbid, {}) == []

    # Other workspaces can't see it.
    assert (
        await client.get(f"/workspaces/{wid}/databases/{dbid}", headers=tokens.headers(BOB))
    ).status_code in (403, 404)


async def test_filters_and_sorts(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    db = await make_db(client, tokens, wid, template="projects")
    dbid = db["page"]["id"]
    status, priority, due, effort, tags = (
        prop_id(db, n) for n in ("Status", "Priority", "Due", "Effort", "Tags")
    )
    rows = [
        ("Alpha", {priority: "High", due: "2026-12-04", effort: 5, tags: ["Design"]}),
        ("Bravo", {priority: "Low", due: "2026-12-02", effort: 1, tags: ["Design", "Research"]}),
        ("Charlie", {priority: "High", due: "2026-12-10", effort: 8}),
        ("Delta", {priority: "Medium", effort: 3, status: "Done"}),
        ("Echo", {priority: "High", due: "2026-11-29"}),
    ]
    for title, values in rows:
        await add_row(client, tokens, wid, dbid, title, values)

    async def q(
        conditions: list[dict[str, Any]], sorts: list[dict[str, Any]] | None = None, mode: str = "and"
    ) -> list[str]:
        return await query(
            client,
            tokens,
            wid,
            dbid,
            {"filter": {"mode": mode, "conditions": conditions}, "sorts": sorts or []},
        )

    high_this_week = [
        {"property": priority, "op": "equals", "value": "High"},
        {"property": due, "op": "within", "value": "this_week"},
    ]
    assert await q(high_this_week) == ["Alpha"]
    assert await q([{"property": due, "op": "before", "value": "today"}]) == ["Bravo", "Echo"]
    assert await q([{"property": due, "op": "is_empty"}]) == ["Delta"]
    assert await q([{"property": effort, "op": "gte", "value": 5}]) == ["Alpha", "Charlie"]
    assert await q([{"property": tags, "op": "contains", "value": "Research"}]) == ["Bravo"]
    assert await q([{"property": "title", "op": "contains", "value": "ar"}]) == ["Charlie"]
    assert await q([{"property": status, "op": "not_equals", "value": "Done"}]) == [
        "Alpha",
        "Bravo",
        "Charlie",
        "Echo",
    ]
    either = [
        {"property": effort, "op": "lt", "value": 2},
        {"property": status, "op": "equals", "value": "Done"},
    ]
    assert await q(either, mode="or") == ["Bravo", "Delta"]
    # Select sorts follow the option order (High, Medium, Low), empty values last.
    by_priority = await q(
        [], [{"property": priority, "direction": "asc"}, {"property": "title", "direction": "desc"}]
    )
    assert by_priority == ["Echo", "Charlie", "Alpha", "Delta", "Bravo"]
    assert await q([], [{"property": effort, "direction": "desc"}]) == [
        "Charlie",
        "Alpha",
        "Delta",
        "Bravo",
        "Echo",
    ]

    # Operators must suit the type, and properties must exist.
    for bad in (
        {"property": priority, "op": "gt", "value": 1},
        {"property": str(uuid.uuid4()), "op": "is_empty"},
        {"property": due, "op": "within", "value": "someday"},
    ):
        resp = await client.post(
            f"/workspaces/{wid}/databases/{dbid}/query",
            json={"query": {"filter": {"conditions": [bad]}}},
            headers=tokens.headers(ALICE),
        )
        assert resp.status_code == 400, bad

    # Saved in a view, the filter is checked and kept.
    view = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/views",
        json={"name": "Urgent", "type": "table", "config": {"filter": {"conditions": high_this_week}}},
        headers=tokens.headers(ALICE),
    )
    assert view.status_code == 201, view.text
    assert view.json()["config"]["filter"]["conditions"][0]["value"] == option(db, "Priority", "High")


async def test_ask_your_database(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    db = await make_db(client, tokens, wid, template="projects")
    dbid = db["page"]["id"]
    priority, due = prop_id(db, "Priority"), prop_id(db, "Due")
    for title, p, d in (
        ("Fix login", "High", TODAY),
        ("Write docs", "Low", TODAY),
        ("Launch", "High", TODAY + timedelta(days=10)),
        ("Hotfix", "High", TODAY - timedelta(days=2)),
    ):
        await add_row(client, tokens, wid, dbid, title, {priority: p, due: d.isoformat()})

    resp = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/ask",
        json={"question": "show high-priority items due this week", "today": TODAY.isoformat()},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert [r["title"] for r in body["rows"]["rows"]] == ["Fix login", "Hotfix"]
    conditions = body["query"]["filter"]["conditions"]
    assert {"property": priority, "op": "equals", "value": option(db, "Priority", "High")} in conditions
    assert {"property": due, "op": "within", "value": "this_week"} in conditions

    nothing = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/ask",
        json={"question": "what is the meaning of life"},
        headers=tokens.headers(ALICE),
    )
    assert nothing.status_code == 400


async def test_design_from_prompt(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    db = await make_db(client, tokens, wid, prompt="a project tracker for a mobile app launch")
    assert db["page"]["title"].startswith("A project tracker")
    assert {p["name"] for p in db["properties"]} == {"Status", "Priority", "Due"}
    assert db["views"][0]["type"] == "board"
    rows = await query(client, tokens, wid, db["page"]["id"], {})
    assert rows == ["Plan the work", "Do the work"]


async def test_property_changes(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    db = await make_db(client, tokens, wid, template="projects")
    dbid, priority = db["page"]["id"], prop_id(db, "Priority")
    row = await add_row(client, tokens, wid, dbid, "A", {priority: "High"})

    # select -> text keeps the option's name.
    resp = await client.patch(
        f"/workspaces/{wid}/databases/{dbid}/properties/{priority}",
        json={"type": "text"},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 200 and resp.json()["config"] == {}
    rows = (
        await client.post(f"/workspaces/{wid}/databases/{dbid}/query", json={}, headers=tokens.headers(ALICE))
    ).json()
    assert rows["rows"][0]["values"][priority] == "High"

    # Relation: only rows of the target database.
    other = await make_db(client, tokens, wid, template="reading")
    book = await add_row(client, tokens, wid, other["page"]["id"], "Dune", {})
    rel = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/properties",
        json={"name": "Books", "type": "relation", "config": {"database_id": other["page"]["id"]}},
        headers=tokens.headers(ALICE),
    )
    assert rel.status_code == 201, rel.text
    ok = await client.patch(
        f"/workspaces/{wid}/databases/{dbid}/rows/{row['id']}",
        json={"values": {rel.json()["id"]: [book["id"]]}},
        headers=tokens.headers(ALICE),
    )
    assert ok.status_code == 200
    linked = (
        await client.get(
            f"/workspaces/{wid}/databases/{dbid}/rows/{row['id']}", headers=tokens.headers(ALICE)
        )
    ).json()
    assert linked["pages"][book["id"]]["title"] == "Dune"
    wrong = await client.patch(
        f"/workspaces/{wid}/databases/{dbid}/rows/{row['id']}",
        json={"values": {rel.json()["id"]: [row["id"]]}},
        headers=tokens.headers(ALICE),
    )
    assert wrong.status_code == 400

    # Deleting a property removes its values and un-groups views that used it.
    status = prop_id(db, "Status")
    assert (
        await client.delete(
            f"/workspaces/{wid}/databases/{dbid}/properties/{status}", headers=tokens.headers(ALICE)
        )
    ).status_code == 204
    fresh = (await client.get(f"/workspaces/{wid}/databases/{dbid}", headers=tokens.headers(ALICE))).json()
    assert fresh["views"][0]["config"]["group_by"] is None


async def test_ai_column_fills_twenty_papers_with_progress(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
    db: AsyncSession,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    papers = await make_db(client, tokens, wid, template="papers")
    dbid, summary, authors = papers["page"]["id"], prop_id(papers, "Summary"), prop_id(papers, "Authors")
    ids = [
        (await add_row(client, tokens, wid, dbid, f"Paper {i:02d}", {authors: f"Author {i}"}))["id"]
        for i in range(20)
    ]
    jobs.ai_fills.clear()  # new rows queue refreshes; start from the explicit fill

    resp = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/properties/{summary}/fill",
        json={},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 200 and resp.json() == {"total": 20}
    assert [(j.property_id, j.row_ids) for j in jobs.ai_fills] == [(uuid.UUID(summary), None)]
    # A second click while it runs is refused.
    again = await client.post(
        f"/workspaces/{wid}/databases/{dbid}/properties/{summary}/fill",
        json={},
        headers=tokens.headers(ALICE),
    )
    assert again.status_code == 400

    # One at a time: the test database runs every session on one connection.
    deps = FillDeps(sessionmaker=sessionmaker, chat=ai.fast, events=events, concurrency=1)
    await run_fill(deps, uuid.UUID(summary))

    rows = (
        await client.post(f"/workspaces/{wid}/databases/{dbid}/query", json={}, headers=tokens.headers(ALICE))
    ).json()
    assert len(rows["rows"]) == 20
    assert all(r["values"][summary].startswith("AI: ") for r in rows["rows"])
    progress = [e for _, e in events.published if e.get("type") == "database" and e["property_id"] == summary]
    assert [e["done"] for e in progress if e["status"] == "running"] == list(range(1, 21))
    assert progress[-1]["status"] == "done"
    prop = await db.scalar(select(DbProperty).where(DbProperty.id == uuid.UUID(summary)))
    assert prop is not None and prop.config["run"]["status"] == "done" and prop.config["run"]["done"] == 20
    usage = (await db.scalars(select(UsageEvent).where(UsageEvent.kind == UsageKind.ai_column))).all()
    assert len(usage) == 20

    # Nothing changed: a refresh fills nothing.
    events.published.clear()
    await run_fill(deps, uuid.UUID(summary), row_ids=[uuid.UUID(i) for i in ids])
    assert [e for _, e in events.published if e.get("status") == "running"] == []

    # Editing a row queues a refresh of just that row, after a pause, once.
    jobs.ai_fills.clear()
    for title in ("Paper 00 (revised)", "Paper 00 (revised again)"):
        await client.patch(
            f"/workspaces/{wid}/databases/{dbid}/rows/{ids[0]}",
            json={"title": title},
            headers=tokens.headers(ALICE),
        )
    assert [(j.row_ids, j.delay_seconds) for j in jobs.ai_fills] == [([uuid.UUID(ids[0])], 30)]
    await run_fill(deps, uuid.UUID(summary), row_ids=[uuid.UUID(ids[0])])
    row = await db.get(DbRow, uuid.UUID(ids[0]), populate_existing=True)
    assert row is not None and "_queued" not in row.ai_meta


async def test_new_ai_column_starts_filling(
    client: httpx.AsyncClient, tokens: TokenFactory, jobs: RecordingJobQueue
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    db = await make_db(client, tokens, wid, template="reading")
    await add_row(client, tokens, wid, db["page"]["id"], "Dune", {})
    jobs.ai_fills.clear()
    resp = await client.post(
        f"/workspaces/{wid}/databases/{db['page']['id']}/properties",
        json={"name": "Genre", "type": "ai", "config": {"prompt": "Name the genre in one word."}},
        headers=tokens.headers(ALICE),
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["config"]["run"]["total"] == 1
    assert [j.property_id for j in jobs.ai_fills] == [uuid.UUID(resp.json()["id"])]
    no_prompt = await client.post(
        f"/workspaces/{wid}/databases/{db['page']['id']}/properties",
        json={"name": "Empty", "type": "ai"},
        headers=tokens.headers(ALICE),
    )
    assert no_prompt.status_code == 400


@pytest.mark.parametrize("template", ["blank", "papers", "projects", "reading", "meetings"])
async def test_every_template_builds(client: httpx.AsyncClient, tokens: TokenFactory, template: str) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    db = await make_db(client, tokens, wid, template=template)
    assert db["views"]
