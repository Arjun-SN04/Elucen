"""Databases: a page of kind `database` with typed properties, rows (child pages of kind
`database_row`) and saved views. Filtering and sorting are in `db_query`."""

import secrets
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, NotFound
from app.db.base import utcnow
from app.db.models import DbProperty, DbRow, DbView, Page, PageContent, WorkspaceMember
from app.services import pages as page_svc
from app.services.db_query import (
    PROPERTY_TYPES,
    TITLE,
    QueryError,
    ViewQuery,
    check_query,
    clean_value,
    convert_value,
    filter_sql,
    option_id,
    options,
    order_sql,
)
from app.services.db_templates import DatabaseSpec, SpecView, option_color
from app.services.ordering import key_between
from app.services.page_access import hidden_page_ids

DATABASE = "database"
ROW = "database_row"
MAX_PROPERTIES = 60
MAX_VIEWS = 20
MAX_ROWS = 2000


@dataclass(frozen=True)
class Database:
    page: Page
    properties: list[DbProperty]
    views: list[DbView]

    @property
    def props_by_id(self) -> dict[str, DbProperty]:
        return {str(p.id): p for p in self.properties}


@dataclass(frozen=True)
class RowData:
    page: Page
    row: DbRow


def new_option_id() -> str:
    return secrets.token_hex(4)


# ---------------------------------------------------------------------------- loading


async def get_database(
    session: AsyncSession, workspace_id: uuid.UUID, database_id: uuid.UUID, *, viewer_id: str
) -> Database:
    page = await page_svc.get_page(session, workspace_id, database_id, viewer_id=viewer_id)
    if page.kind != DATABASE:
        raise NotFound("Database not found.")
    return await load(session, page)


async def load(session: AsyncSession, page: Page) -> Database:
    props = (
        await session.scalars(
            select(DbProperty)
            .where(DbProperty.database_id == page.id)
            .order_by(DbProperty.position, DbProperty.id)
        )
    ).all()
    views = (
        await session.scalars(
            select(DbView).where(DbView.database_id == page.id).order_by(DbView.position, DbView.id)
        )
    ).all()
    return Database(page=page, properties=list(props), views=list(views))


# ---------------------------------------------------------------------------- creating


def _clean_config(
    type_: str, config: dict[str, Any], *, existing: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Keep only the settings that apply to the type; give options ids and colours."""
    base = dict(existing or {})
    out: dict[str, Any] = {}
    if type_ in ("select", "multi_select"):
        raw = config.get("options", base.get("options")) or []
        seen: set[str] = set()
        opts = []
        for i, o in enumerate(raw):
            oid = str(o.get("id") or new_option_id())
            name = str(o.get("name") or "").strip()[:100]
            if not name or oid in seen:
                continue
            seen.add(oid)
            opts.append({"id": oid, "name": name, "color": str(o.get("color") or option_color(name, i))[:20]})
        out["options"] = opts
    elif type_ == "relation":
        target = config.get("database_id", base.get("database_id"))
        if not target:
            raise AppError("Pick the database this relation points to.", code="invalid_property")
        out["database_id"] = str(target)
    elif type_ == "ai":
        prompt = str(config.get("prompt", base.get("prompt")) or "").strip()
        if not prompt:
            raise AppError(
                "An AI column needs an instruction, like “Summarize this in 2 sentences”.",
                code="invalid_property",
            )
        out["prompt"] = prompt[:2000]
        auto = config.get("auto_update", base.get("auto_update"))
        out["auto_update"] = True if auto is None else bool(auto)
        if "run" in base:
            out["run"] = base["run"]
    elif type_ == "number":
        fmt = config.get("format", base.get("format"))
        if fmt:
            out["format"] = fmt
    return out


async def _check_relation_target(
    session: AsyncSession, workspace_id: uuid.UUID, config: dict[str, Any], viewer_id: str
) -> None:
    if "database_id" in config:
        await get_database(session, workspace_id, uuid.UUID(config["database_id"]), viewer_id=viewer_id)


async def create_from_spec(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: str,
    *,
    parent_id: uuid.UUID | None,
    spec: DatabaseSpec,
    title: str | None = None,
) -> Database:
    if parent_id is not None:
        parent = await page_svc.get_page(session, workspace_id, parent_id, viewer_id=user_id)
        if parent.kind != "page":
            raise AppError("A database can only go inside a regular page.", code="invalid_parent")
    page = await page_svc.create_page(
        session,
        workspace_id,
        user_id,
        parent_id=parent_id,
        title=(title or spec.title)[:500],
        icon=spec.icon,
        doc=None,
    )
    page.kind = DATABASE

    props: dict[str, DbProperty] = {}
    position: str | None = None
    for p in spec.properties:
        position = key_between(position, None)
        config: dict[str, Any] = {}
        if p.type in ("select", "multi_select"):
            config["options"] = [{"name": n} for n in dict.fromkeys(p.options)]
        if p.type == "ai":
            config["prompt"] = p.prompt
        prop = DbProperty(
            workspace_id=workspace_id,
            database_id=page.id,
            name=p.name,
            type=p.type,
            config=_clean_config(p.type, config),
            position=position,
        )
        session.add(prop)
        props[p.name.lower()] = prop
    await session.flush()

    view_position: str | None = None
    for v in spec.views or [SpecView(name="Table", type="table")]:
        view_position = key_between(view_position, None)
        cfg: dict[str, Any] = {}
        if v.group_by and v.group_by.lower() in props:
            cfg["group_by"] = str(props[v.group_by.lower()].id)
        if v.date_property and v.date_property.lower() in props:
            cfg["date_property"] = str(props[v.date_property.lower()].id)
        session.add(
            DbView(
                workspace_id=workspace_id,
                database_id=page.id,
                name=v.name,
                type=v.type,
                config=cfg,
                position=view_position,
            )
        )

    by_id = {str(p.id): p for p in props.values()}
    for r in spec.rows:
        values: dict[str, Any] = {}
        for name, raw in r.values.items():
            target = props.get(name.lower())
            if target is None or target.type == "ai":
                continue
            value = convert_value(target, raw)
            if value is not None:
                values[str(target.id)] = value
        await _insert_row(session, page, user_id, title=r.title, icon=None, values=values, props=by_id)
    await session.flush()
    return await load(session, page)


async def _insert_row(
    session: AsyncSession,
    database: Page,
    user_id: str,
    *,
    title: str,
    icon: str | None,
    values: dict[str, Any],
    props: dict[str, DbProperty],
) -> RowData:
    count = await session.scalar(
        select(func.count()).select_from(DbRow).where(DbRow.database_id == database.id)
    )
    if (count or 0) >= MAX_ROWS:
        raise AppError(f"A database can have up to {MAX_ROWS} rows.", code="too_many_rows")
    position = key_between(
        await session.scalar(
            select(func.max(Page.position)).where(Page.parent_id == database.id, Page.archived_at.is_(None))
        ),
        None,
    )
    page = Page(
        workspace_id=database.workspace_id,
        parent_id=database.id,
        title=title,
        icon=icon,
        position=position,
        kind=ROW,
        created_by=user_id,
        updated_by=user_id,
    )
    session.add(page)
    await session.flush()
    session.add(PageContent(page_id=page.id, doc_json=page_svc.EMPTY_DOC, plain_text="", updated_by=user_id))
    row = DbRow(
        page_id=page.id,
        database_id=database.id,
        workspace_id=database.workspace_id,
        values=_clean_values(values, props),
    )
    session.add(row)
    await session.flush()
    return RowData(page=page, row=row)


# ---------------------------------------------------------------------------- properties


async def add_property(
    session: AsyncSession,
    db: Database,
    viewer_id: str,
    *,
    name: str,
    type_: str,
    config: dict[str, Any],
    after_id: uuid.UUID | None,
) -> DbProperty:
    if len(db.properties) >= MAX_PROPERTIES:
        raise AppError(f"A database can have up to {MAX_PROPERTIES} properties.", code="too_many_properties")
    if type_ not in PROPERTY_TYPES:
        raise AppError("Unknown property type.", code="invalid_property")
    cleaned = _clean_config(type_, config)
    await _check_relation_target(session, db.page.workspace_id, cleaned, viewer_id)
    position = _position_after(db.properties, after_id)
    prop = DbProperty(
        workspace_id=db.page.workspace_id,
        database_id=db.page.id,
        name=_unique_name(name, db.properties),
        type=type_,
        config=cleaned,
        position=position,
    )
    session.add(prop)
    await session.flush()
    return prop


def _unique_name(name: str, props: list[DbProperty], *, skip: DbProperty | None = None) -> str:
    taken = {p.name.lower() for p in props if p is not skip} | {"title"}
    if name.lower() not in taken:
        return name
    n = 2
    while f"{name} {n}".lower() in taken:
        n += 1
    return f"{name} {n}"


class _Positioned(Protocol):
    id: uuid.UUID
    position: str


def _position_after(items: Sequence[_Positioned], after_id: uuid.UUID | None) -> str:
    ordered = sorted(items, key=lambda p: p.position)
    if after_id is None:
        return key_between(ordered[-1].position if ordered else None, None)
    for i, p in enumerate(ordered):
        if p.id == after_id:
            nxt = ordered[i + 1].position if i + 1 < len(ordered) else None
            return key_between(p.position, nxt)
    raise NotFound("Property not found.")


def get_property(db: Database, property_id: uuid.UUID) -> DbProperty:
    for p in db.properties:
        if p.id == property_id:
            return p
    raise NotFound("Property not found.")


async def update_property(
    session: AsyncSession,
    db: Database,
    prop: DbProperty,
    viewer_id: str,
    *,
    name: str | None,
    type_: str | None,
    config: dict[str, Any] | None,
) -> DbProperty:
    if name is not None:
        prop.name = _unique_name(name, db.properties, skip=prop)
    new_type = type_ or prop.type
    if type_ is not None or config is not None:
        cleaned = _clean_config(
            new_type, config or {}, existing=prop.config if new_type == prop.type else None
        )
        if new_type == "relation":
            await _check_relation_target(session, db.page.workspace_id, cleaned, viewer_id)
        old_options = {o["id"]: o["name"] for o in options(prop)}
        prop.type = new_type
        prop.config = cleaned
        await _rewrite_values(session, db, prop, old_options)
    prop.updated_at = utcnow()
    await session.flush()
    return prop


async def _rewrite_values(
    session: AsyncSession, db: Database, prop: DbProperty, old_options: dict[str, str]
) -> None:
    """Carry values over after a type or options change; drop the ones that don't fit."""
    key = str(prop.id)
    rows = (
        await session.scalars(select(DbRow).where(DbRow.database_id == db.page.id, DbRow.values.has_key(key)))
    ).all()
    for row in rows:
        value = row.values.get(key)
        # Option ids mean nothing to other types: carry the option's name instead.
        if old_options:
            if isinstance(value, str) and value in old_options:
                value = old_options[value]
            elif isinstance(value, list):
                value = [old_options.get(v, v) for v in value]
        new = convert_value(prop, value)
        values = dict(row.values)
        if new is None:
            values.pop(key, None)
        else:
            values[key] = new
        row.values = values


async def delete_property(session: AsyncSession, db: Database, prop: DbProperty) -> None:
    key = str(prop.id)
    rows = (
        await session.scalars(select(DbRow).where(DbRow.database_id == db.page.id, DbRow.values.has_key(key)))
    ).all()
    for row in rows:
        row.values = {k: v for k, v in row.values.items() if k != key}
        row.ai_meta = {k: v for k, v in row.ai_meta.items() if k != key}
    for view in db.views:
        cfg = dict(view.config)
        changed = False
        for field in ("group_by", "date_property"):
            if cfg.get(field) == key:
                cfg.pop(field)
                changed = True
        if changed:
            view.config = cfg
    await session.delete(prop)
    await session.flush()


async def move_property(
    db: Database, prop: DbProperty, *, after_id: uuid.UUID | None, before_id: uuid.UUID | None
) -> None:
    others = sorted((p for p in db.properties if p.id != prop.id), key=lambda p: p.position)
    above = next((p.position for p in others if p.id == after_id), None) if after_id else None
    below = next((p.position for p in others if p.id == before_id), None) if before_id else None
    if above is None and below is None:
        above = others[-1].position if others else None
    try:
        prop.position = key_between(above, below)
    except ValueError as exc:
        raise AppError("Those properties aren't next to each other.", code="invalid_move") from exc


# ---------------------------------------------------------------------------- views


def _clean_view_config(config: dict[str, Any], db: Database, type_: str) -> dict[str, Any]:
    props = db.props_by_id
    cfg = dict(config)
    if cfg.get("filter") or cfg.get("sorts"):
        query = check_query(
            ViewQuery.model_validate({"filter": cfg.get("filter"), "sorts": cfg.get("sorts", [])}), props
        )
        cfg["filter"] = query.filter.model_dump() if query.filter else None
        cfg["sorts"] = [s.model_dump() for s in query.sorts]
    group_by = cfg.get("group_by")
    if group_by and (group_by not in props or props[group_by].type not in ("select", "person", "checkbox")):
        raise QueryError("A board groups by a select, person or checkbox property.")
    date_prop = cfg.get("date_property")
    if date_prop and (date_prop not in props or props[date_prop].type != "date"):
        raise QueryError("A calendar needs a date property.")
    if type_ == "board" and not group_by:
        first = next((p for p in db.properties if p.type == "select"), None)
        if first is None:
            raise QueryError("Add a select property (like Status) to group a board by.")
        cfg["group_by"] = str(first.id)
    if type_ == "calendar" and not date_prop:
        first = next((p for p in db.properties if p.type == "date"), None)
        if first is None:
            raise QueryError("Add a date property to show a calendar.")
        cfg["date_property"] = str(first.id)
    cfg["hidden"] = [h for h in cfg.get("hidden", []) if h in props]
    cfg["order"] = [h for h in cfg.get("order", []) if h in props or h == TITLE]
    cfg["widths"] = {k: v for k, v in (cfg.get("widths") or {}).items() if k in props or k == TITLE}
    return cfg


async def add_view(
    session: AsyncSession, db: Database, *, name: str, type_: str, config: dict[str, Any]
) -> DbView:
    if len(db.views) >= MAX_VIEWS:
        raise AppError(f"A database can have up to {MAX_VIEWS} views.", code="too_many_views")
    view = DbView(
        workspace_id=db.page.workspace_id,
        database_id=db.page.id,
        name=name,
        type=type_,
        config=_clean_view_config(config, db, type_),
        position=_position_after(db.views, None),
    )
    session.add(view)
    await session.flush()
    return view


def get_view(db: Database, view_id: uuid.UUID) -> DbView:
    for v in db.views:
        if v.id == view_id:
            return v
    raise NotFound("View not found.")


async def update_view(
    session: AsyncSession,
    db: Database,
    view: DbView,
    *,
    name: str | None,
    type_: str | None,
    config: dict[str, Any] | None,
) -> DbView:
    if name is not None:
        view.name = name
    if type_ is not None:
        view.type = type_
    if config is not None or type_ is not None:
        view.config = _clean_view_config(config if config is not None else view.config, db, view.type)
    view.updated_at = utcnow()
    await session.flush()
    return view


async def delete_view(session: AsyncSession, db: Database, view: DbView) -> None:
    if len(db.views) <= 1:
        raise AppError("A database needs at least one view.", code="last_view")
    await session.delete(view)
    await session.flush()


# ---------------------------------------------------------------------------- rows


def _clean_values(
    values: dict[str, Any], props: dict[str, DbProperty], *, keep_ai: bool = False
) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, raw in values.items():
        prop = props.get(key)
        if prop is None:
            raise QueryError("That property doesn't exist in this database.")
        if prop.type == "ai" and not keep_ai:
            raise QueryError(f"“{prop.name}” is filled in by AI.")
        out[key] = clean_value(prop, raw)
    return out


async def _check_references(
    session: AsyncSession, db: Database, values: dict[str, Any], viewer_id: str
) -> None:
    """People must be members; related pages must be rows of the relation's database."""
    for key, value in values.items():
        prop = db.props_by_id[key]
        if value is None:
            continue
        if prop.type == "person":
            member = await session.scalar(
                select(WorkspaceMember.user_id).where(
                    WorkspaceMember.workspace_id == db.page.workspace_id, WorkspaceMember.user_id == value
                )
            )
            if member is None:
                raise QueryError(f"“{prop.name}” must be a member of this workspace.")
        if prop.type == "relation":
            target = uuid.UUID(prop.config["database_id"])
            hidden = await hidden_page_ids(session, db.page.workspace_id, viewer_id)
            found = (
                set(
                    (
                        await session.scalars(
                            select(DbRow.page_id)
                            .join(Page, Page.id == DbRow.page_id)
                            .where(
                                DbRow.database_id == target,
                                DbRow.page_id.in_([uuid.UUID(v) for v in value]),
                                Page.archived_at.is_(None),
                            )
                        )
                    ).all()
                )
                - hidden
            )
            if len(found) != len(value):
                raise QueryError(f"“{prop.name}” can only link to rows of its database.")


async def create_row(
    session: AsyncSession, db: Database, user_id: str, *, title: str, icon: str | None, values: dict[str, Any]
) -> RowData:
    cleaned = _clean_values(values, db.props_by_id)
    await _check_references(session, db, cleaned, user_id)
    return await _insert_row(
        session,
        db.page,
        user_id,
        title=title,
        icon=icon,
        values={k: v for k, v in cleaned.items() if v is not None},
        props=db.props_by_id,
    )


async def get_row(session: AsyncSession, db: Database, row_id: uuid.UUID, *, viewer_id: str) -> RowData:
    page = await page_svc.get_page(session, db.page.workspace_id, row_id, viewer_id=viewer_id)
    row = await session.get(DbRow, row_id)
    if page.kind != ROW or row is None or row.database_id != db.page.id:
        raise NotFound("Row not found.")
    return RowData(page=page, row=row)


async def update_row(
    session: AsyncSession,
    db: Database,
    data: RowData,
    user_id: str,
    *,
    title: str | None,
    values: dict[str, Any] | None,
    after_id: uuid.UUID | None,
    before_id: uuid.UUID | None,
) -> bool:
    """Returns whether anything an AI column reads changed."""
    changed = False
    if title is not None and title != data.page.title:
        data.page.title = title
        changed = True
    if values:
        cleaned = _clean_values(values, db.props_by_id)
        await _check_references(session, db, cleaned, user_id)
        merged = dict(data.row.values)
        for key, value in cleaned.items():
            if value is None:
                merged.pop(key, None)
            else:
                merged[key] = value
        if merged != data.row.values:
            data.row.values = merged
            changed = True
    if after_id is not None or before_id is not None:
        await page_svc.move_page(
            session,
            data.page,
            viewer_id=user_id,
            parent_id=db.page.id,
            before_id=before_id,
            after_id=after_id,
        )
    data.page.updated_by = user_id
    data.page.updated_at = utcnow()
    await session.flush()
    return changed


async def query_rows(
    session: AsyncSession, db: Database, viewer_id: str, query: ViewQuery, *, today: date | None = None
) -> list[RowData]:
    props = db.props_by_id
    checked = check_query(query, props)
    hidden = await hidden_page_ids(session, db.page.workspace_id, viewer_id)
    stmt = (
        select(Page, DbRow)
        .join(DbRow, DbRow.page_id == Page.id)
        .where(DbRow.database_id == db.page.id, Page.archived_at.is_(None), Page.kind == ROW)
        .where(filter_sql(checked.filter, props, today or date.today()))
        .order_by(*order_sql(checked.sorts, props))
        .limit(MAX_ROWS)
    )
    result = await session.execute(stmt)
    return [RowData(page=p, row=r) for p, r in result.all() if p.id not in hidden]


async def relation_titles(
    session: AsyncSession, db: Database, rows: list[RowData], viewer_id: str
) -> dict[str, Page]:
    ids: set[uuid.UUID] = set()
    for prop in db.properties:
        if prop.type != "relation":
            continue
        for r in rows:
            for v in r.row.values.get(str(prop.id)) or []:
                ids.add(uuid.UUID(v))
    if not ids:
        return {}
    hidden = await hidden_page_ids(session, db.page.workspace_id, viewer_id)
    pages = (
        await session.scalars(
            select(Page).where(
                Page.workspace_id == db.page.workspace_id,
                Page.id.in_(ids - hidden),
                Page.archived_at.is_(None),
            )
        )
    ).all()
    return {str(p.id): p for p in pages}


def display_value(prop: DbProperty, value: Any) -> str:
    """A value as text, for indexing and AI prompts."""
    if value is None:
        return ""
    if prop.type == "select":
        return next((str(o["name"]) for o in options(prop) if o["id"] == value), "")
    if prop.type == "multi_select":
        names = {o["id"]: str(o["name"]) for o in options(prop)}
        return ", ".join(names[v] for v in value if v in names)
    if prop.type == "checkbox":
        return "Yes" if value else "No"
    if prop.type == "relation":
        return f"{len(value)} linked"
    return str(value)


async def row_properties_text(session: AsyncSession, page_id: uuid.UUID) -> str | None:
    """A database row's values as "Name: value" lines (for indexing), or None for other pages."""
    row = await session.get(DbRow, page_id)
    if row is None:
        return None
    props = (await session.scalars(select(DbProperty).where(DbProperty.database_id == row.database_id))).all()
    lines = []
    for prop in sorted(props, key=lambda p: p.position):
        text = display_value(prop, row.values.get(str(prop.id)))
        if text:
            lines.append(f"{prop.name}: {text}")
    return "\n".join(lines) or None


__all__ = ["DATABASE", "ROW", "Database", "RowData", "option_id"]
