"""AI for databases: AI columns (filled by a background job), "ask your database" (a question
becomes a validated filter), and designing a database from a description."""

import asyncio
import hashlib
import json
import re
import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

import structlog
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import tracing
from app.core.errors import AppError
from app.core.events import EventBus
from app.db.base import utcnow
from app.db.models import DbProperty, DbRow, Page, PageContent, UsageEvent, UsageKind, Workspace
from app.llm.client import ChatMessage, ChatModel, LLMError, StreamResult
from app.services import plans
from app.services.databases import ROW, Database, display_value
from app.services.db_query import RANGES, TITLE, FilterGroup, QueryError, ViewQuery, check_query, options
from app.services.db_templates import DESIGN_SYSTEM_PROMPT, DatabaseSpec

log = structlog.get_logger(__name__)

BODY_CHARS = 6000
FILL_CONCURRENCY = 4
# Don't queue another refresh for a row while one is waiting this long.
REFRESH_DEBOUNCE = timedelta(seconds=30)


def parse_json_object(text: str) -> Any:
    """The JSON object in a model reply, allowing code fences or a sentence around it."""
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    candidate = fenced.group(1) if fenced else text
    start, end = candidate.find("{"), candidate.rfind("}")
    if start == -1 or end <= start:
        raise ValueError("no JSON object")
    return json.loads(candidate[start : end + 1])


# ---------------------------------------------------------------------------- AI columns

FILL_SYSTEM_PROMPT = """You fill in one cell of an AI column in a database.
Follow the column's instruction using only the row's data below. Reply with the value only:
no preamble, no quotes, no labels. Keep it short (under 60 words) unless the instruction asks
for more. If the row doesn't have the information, reply "Not enough information"."""


def fill_messages(
    prop: DbProperty, title: str, fields: list[tuple[str, str]], body: str
) -> list[ChatMessage]:
    lines = [f"Title: {title or 'Untitled'}", *(f"{name}: {value}" for name, value in fields if value)]
    row = "\n".join(lines)
    if body.strip():
        row += f"\n\nPage text:\n{body[:BODY_CHARS]}"
    instruction = str(prop.config.get("prompt") or "")
    return [
        ChatMessage("system", FILL_SYSTEM_PROMPT),
        ChatMessage("user", f"Column: {prop.name}\nInstruction: {instruction}\n\n<row>\n{row}\n</row>"),
    ]


def input_hash(messages: list[ChatMessage]) -> str:
    return hashlib.sha256("\n".join(m.content for m in messages).encode()).hexdigest()[:32]


async def _row_inputs(
    session: AsyncSession, prop: DbProperty, props: list[DbProperty], row: DbRow
) -> tuple[list[ChatMessage], Page] | None:
    page = await session.get(Page, row.page_id)
    if page is None or page.archived_at is not None:
        return None
    content = await session.get(PageContent, row.page_id)
    # The other columns (not AI ones, so columns don't feed each other in loops).
    fields = [
        (p.name, display_value(p, row.values.get(str(p.id))))
        for p in sorted(props, key=lambda p: p.position)
        if p.type not in ("ai", "relation") and p.id != prop.id
    ]
    return fill_messages(prop, page.title, fields, content.plain_text if content else ""), page


def _needs_fill(row: DbRow, prop: DbProperty, digest: str) -> bool:
    key = str(prop.id)
    meta = row.ai_meta.get(key) or {}
    return row.values.get(key) in (None, "") or meta.get("input") != digest


async def start_fill(session: AsyncSession, db: Database, prop: DbProperty, *, only_missing: bool) -> int:
    """Count the rows to fill and mark the column as running. The caller enqueues the job."""
    if prop.type != "ai":
        raise AppError("Only AI columns are filled in by AI.", code="not_ai_column")
    run = prop.config.get("run") or {}
    if run.get("status") == "running":
        raise AppError("This column is already being filled in.", code="already_running")
    rows = (
        await session.scalars(
            select(DbRow)
            .join(Page, Page.id == DbRow.page_id)
            .where(DbRow.database_id == db.page.id, Page.archived_at.is_(None))
        )
    ).all()
    total = 0
    for row in rows:
        inputs = await _row_inputs(session, prop, db.properties, row)
        if inputs is not None and (not only_missing or _needs_fill(row, prop, input_hash(inputs[0]))):
            total += 1
    prop.config = {
        **prop.config,
        "run": {
            "status": "running",
            "done": 0,
            "failed": 0,
            "total": total,
            "started_at": utcnow().isoformat(),
        },
    }
    await session.flush()
    return total


@dataclass(frozen=True)
class FillDeps:
    sessionmaker: async_sessionmaker[AsyncSession]
    chat: ChatModel
    events: EventBus
    # Cells filled at the same time.
    concurrency: int = FILL_CONCURRENCY


async def run_fill(
    deps: FillDeps, property_id: uuid.UUID, *, row_ids: list[uuid.UUID] | None = None, force: bool = False
) -> None:
    """Fill an AI column: every row (row_ids None) or some rows. Rows whose inputs haven't
    changed since they were filled are skipped unless `force`. Progress is saved on the
    property and published to the workspace's event stream."""
    async with deps.sessionmaker() as session:
        prop = await session.get(DbProperty, property_id)
        if prop is None or prop.type != "ai":
            return
        workspace = await session.get(Workspace, prop.workspace_id)
        tracing.bind(workspace_id=prop.workspace_id)
        if workspace is not None and await plans.monthly_ai_tokens(session, workspace.id) >= (
            plans.limits_for(workspace).monthly_ai_tokens
        ):
            # Over the monthly allowance: leave the cells as they are.
            if prop.config.get("run", {}).get("status") == "running":
                prop.config = {**prop.config, "run": {**prop.config["run"], "status": "failed"}}
                await session.commit()
            log.info("ai_fill_skipped_over_limit", property_id=str(property_id))
            return
        props = list(
            (
                await session.scalars(select(DbProperty).where(DbProperty.database_id == prop.database_id))
            ).all()
        )
        stmt = select(DbRow).where(DbRow.database_id == prop.database_id)
        if row_ids is not None:
            stmt = stmt.where(DbRow.page_id.in_(row_ids))
        rows = list((await session.scalars(stmt)).all())
        work: list[tuple[uuid.UUID, list[ChatMessage], str]] = []
        for row in rows:
            inputs = await _row_inputs(session, prop, props, row)
            if inputs is None:
                continue
            digest = input_hash(inputs[0])
            if force or _needs_fill(row, prop, digest):
                work.append((row.page_id, inputs[0], digest))
            if row_ids is not None:
                row.ai_meta = {k: v for k, v in row.ai_meta.items() if k != "_queued"}
        whole_column = row_ids is None
        if whole_column:
            prop.config = {
                **prop.config,
                "run": {
                    "status": "running",
                    "done": 0,
                    "failed": 0,
                    "total": len(work),
                    "started_at": utcnow().isoformat(),
                },
            }
        await session.commit()
        workspace_id, database_id = prop.workspace_id, prop.database_id

    done = failed = 0
    lock = asyncio.Lock()
    semaphore = asyncio.Semaphore(deps.concurrency)

    async def publish(status: str, extra: dict[str, Any] | None = None) -> None:
        event = {
            "type": "database",
            "database_id": str(database_id),
            "property_id": str(property_id),
            "status": status,
            "done": done,
            "failed": failed,
            "total": len(work),
            **(extra or {}),
        }
        try:
            await deps.events.publish(workspace_id, event)
        except Exception:
            log.warning("ai_column_publish_failed", exc_info=True)

    async def fill(row_id: uuid.UUID, messages: list[ChatMessage], digest: str) -> None:
        nonlocal done, failed
        async with semaphore:
            value: str | None = None
            error: str | None = None
            result: StreamResult | None = None
            try:
                result = await deps.chat.complete(messages, max_tokens=300)
                value = result.text.strip().strip('"').strip()[:4000] or None
            except LLMError as exc:
                error = str(exc)
            async with deps.sessionmaker() as session:
                row = await session.get(DbRow, row_id)
                if row is not None:
                    key = str(property_id)
                    values = dict(row.values)
                    if value is not None:
                        values[key] = value
                    row.values = values
                    row.ai_meta = {**row.ai_meta, key: {"input": digest if value else None, "error": error}}
                if result is not None:
                    session.add(
                        UsageEvent(
                            workspace_id=workspace_id,
                            user_id=None,
                            kind=UsageKind.ai_column,
                            model=result.model,
                            tokens_in=result.tokens_in,
                            tokens_out=result.tokens_out,
                        )
                    )
                async with lock:
                    if value is None:
                        failed += 1
                    else:
                        done += 1
                    if whole_column:
                        prop_row = await session.get(DbProperty, property_id)
                        if prop_row is not None:
                            prop_row.config = {
                                **prop_row.config,
                                "run": {**(prop_row.config.get("run") or {}), "done": done, "failed": failed},
                            }
                    await session.commit()
                    await publish("running", {"row_id": str(row_id), "value": value})

    try:
        await asyncio.gather(*(fill(*item) for item in work))
        status = "done" if failed == 0 or done > 0 else "failed"
    except Exception:
        log.exception("ai_column_fill_failed", property_id=str(property_id))
        status = "failed"
    if whole_column:
        async with deps.sessionmaker() as session:
            prop_row = await session.get(DbProperty, property_id)
            if prop_row is not None:
                prop_row.config = {
                    **prop_row.config,
                    "run": {
                        **(prop_row.config.get("run") or {}),
                        "status": status,
                        "done": done,
                        "failed": failed,
                    },
                }
                await session.commit()
    await publish(status)


async def refresh_targets(session: AsyncSession, page: Page) -> list[uuid.UUID]:
    """AI columns to refresh after a row changed: the auto-updating ones, unless a refresh for
    this row is already waiting. Marks the row as queued."""
    if page.kind != ROW:
        return []
    row = await session.get(DbRow, page.id)
    if row is None:
        return []
    queued = row.ai_meta.get("_queued")
    if isinstance(queued, str) and utcnow().isoformat() < queued:
        return []
    props = (
        await session.scalars(
            select(DbProperty).where(DbProperty.database_id == row.database_id, DbProperty.type == "ai")
        )
    ).all()
    targets = [p.id for p in props if p.config.get("auto_update", True)]
    if targets:
        row.ai_meta = {**row.ai_meta, "_queued": (utcnow() + REFRESH_DEBOUNCE).isoformat()}
        await session.flush()
    return targets


# ---------------------------------------------------------------------------- ask your database

ASK_SYSTEM_PROMPT = f"""You turn a question about a database into a filter and sort.
Reply with one JSON object and nothing else:
{{"filter": {{"mode": "and"|"or", "conditions": [...]}} | null, "sorts": [...], "explanation": "..."}}

A condition is {{"property": "<property id>", "op": "<operator>", "value": <value>}}.
Conditions may also be a nested group {{"mode": ..., "conditions": [...]}} (one level only).
Operators by property type:
- title, text, url, ai: equals, not_equals, contains, not_contains, is_empty, is_not_empty
- number: equals, not_equals, gt, gte, lt, lte, is_empty, is_not_empty
- select, person: equals, not_equals, is_empty, is_not_empty (value: an option name)
- multi_select, relation: contains, not_contains, is_empty, is_not_empty (value: an option name)
- date: equals, before, after, on_or_before, on_or_after (value: "YYYY-MM-DD", "today",
  "tomorrow" or "yesterday"), within (value: one of {", ".join(RANGES)}), is_empty, is_not_empty
- checkbox: is_checked, is_not_checked (no value)
Weeks start on Monday. "Overdue" means before today.
A sort is {{"property": "<id>", "direction": "asc"|"desc"}}.
Use only the properties listed. "explanation" says in a few words what the view shows, like
"High-priority items due this week". If the question can't be answered with a filter, reply
with {{"filter": null, "sorts": [], "explanation": "<why>"}}."""


def schema_text(db: Database) -> str:
    lines = [f'- "Title" (id: {TITLE}, type: title)']
    for p in db.properties:
        extra = ""
        if p.type in ("select", "multi_select"):
            extra = ", options: " + ", ".join(str(o["name"]) for o in options(p))
        lines.append(f'- "{p.name}" (id: {p.id}, type: {p.type}{extra})')
    return "\n".join(lines)


def _resolve_names(raw: Any, db: Database) -> Any:
    """Let the model name properties by name as well as by id."""
    by_name = {p.name.lower(): str(p.id) for p in db.properties} | {"title": TITLE, "name": TITLE}
    ids = {str(p.id) for p in db.properties} | {TITLE}

    def fix(node: Any) -> Any:
        if isinstance(node, dict):
            out = {k: fix(v) for k, v in node.items()}
            prop = out.get("property")
            if isinstance(prop, str) and prop not in ids:
                out["property"] = by_name.get(prop.strip().lower(), prop)
            return out
        if isinstance(node, list):
            return [fix(n) for n in node]
        return node

    return fix(raw)


@dataclass(frozen=True)
class AskResult:
    query: ViewQuery
    explanation: str
    usage: StreamResult


async def ask(chat: ChatModel, db: Database, question: str, today: date) -> AskResult:
    messages = [
        ChatMessage("system", ASK_SYSTEM_PROMPT),
        ChatMessage(
            "user",
            f"Database: {db.page.title or 'Untitled'}\nProperties:\n{schema_text(db)}\n\n"
            f"Today is {today.isoformat()} ({today.strftime('%A')}).\n\nQuestion: {question}",
        ),
    ]
    last_error = ""
    usage = StreamResult()
    for _ in range(2):  # one retry, telling the model what was wrong
        result = await chat.complete(messages, max_tokens=600)
        usage.model = result.model
        usage.tokens_in += result.tokens_in
        usage.tokens_out += result.tokens_out
        raw: Any = {}
        try:
            raw = _resolve_names(parse_json_object(result.text), db)
            explanation = str(raw.get("explanation") or "").strip()[:300]
            if raw.get("filter") is None and not raw.get("sorts"):
                raise QueryError(explanation or "That question can't be turned into a filter.")
            query = check_query(
                ViewQuery(
                    filter=FilterGroup.model_validate(raw["filter"]) if raw.get("filter") else None,
                    sorts=raw.get("sorts") or [],
                ),
                db.props_by_id,
            )
            return AskResult(query=query, explanation=explanation or "Filtered view", usage=usage)
        except QueryError as exc:
            if raw.get("filter") is None and not raw.get("sorts"):
                raise
            last_error = str(exc)
        except (ValueError, ValidationError, AttributeError, TypeError, KeyError) as exc:
            last_error = f"The reply wasn't valid: {str(exc)[:300]}"
        messages += [
            ChatMessage("assistant", result.text),
            ChatMessage("user", f"{last_error} Reply with corrected JSON only."),
        ]
    raise QueryError("I couldn't turn that into a filter. Try rephrasing, or name the property.")


# ---------------------------------------------------------------------------- design from a prompt


async def design(chat: ChatModel, prompt: str) -> tuple[DatabaseSpec, StreamResult]:
    messages = [ChatMessage("system", DESIGN_SYSTEM_PROMPT), ChatMessage("user", prompt)]
    usage = StreamResult()
    for _ in range(2):
        result = await chat.complete(messages, max_tokens=2500)
        usage.model = result.model
        usage.tokens_in += result.tokens_in
        usage.tokens_out += result.tokens_out
        try:
            return DatabaseSpec.model_validate(parse_json_object(result.text)), usage
        except (ValueError, ValidationError) as exc:
            messages += [
                ChatMessage("assistant", result.text),
                ChatMessage("user", f"That wasn't valid ({str(exc)[:300]}). Reply with corrected JSON only."),
            ]
    raise AppError(
        "The AI couldn't design that database. Try describing it differently.", code="design_failed"
    )
