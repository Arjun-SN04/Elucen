"""Database property types, value checks, and filters/sorts turned into SQLAlchemy expressions.

Filters come from people (the filter bar) and from the model ("ask your database"). Both go
through `check_query`, which only accepts known properties and the operators that make sense
for each type, so the SQL is always built here from a fixed set of expressions. A model never
writes SQL.
"""

import calendar
import re
import uuid
from datetime import date, timedelta
from typing import Annotated, Any, Literal, Union

from pydantic import Field
from sqlalchemy import Boolean, ColumnElement, Float, and_, case, false, func, not_, or_, true
from sqlalchemy.sql.elements import UnaryExpression

from app.core.errors import AppError
from app.db.models import DbProperty, DbRow, Page
from app.schemas.common import ApiModel

PropertyType = Literal[
    "text", "number", "select", "multi_select", "date", "person", "checkbox", "url", "relation", "ai"
]
PROPERTY_TYPES: tuple[str, ...] = PropertyType.__args__  # type: ignore[attr-defined]
TITLE = "title"  # the built-in title "property": the row page's title

Op = Literal[
    "equals",
    "not_equals",
    "contains",
    "not_contains",
    "is_empty",
    "is_not_empty",
    "gt",
    "gte",
    "lt",
    "lte",
    "before",
    "after",
    "on_or_before",
    "on_or_after",
    "within",
    "is_checked",
    "is_not_checked",
]
_EMPTY_OPS = {"is_empty", "is_not_empty"}
_TEXT_OPS = {"equals", "not_equals", "contains", "not_contains", *_EMPTY_OPS}
OPS_BY_TYPE: dict[str, set[str]] = {
    TITLE: _TEXT_OPS,
    "text": _TEXT_OPS,
    "url": _TEXT_OPS,
    "ai": _TEXT_OPS,
    "number": {"equals", "not_equals", "gt", "gte", "lt", "lte", *_EMPTY_OPS},
    "select": {"equals", "not_equals", *_EMPTY_OPS},
    "person": {"equals", "not_equals", *_EMPTY_OPS},
    "multi_select": {"contains", "not_contains", *_EMPTY_OPS},
    "relation": {"contains", "not_contains", *_EMPTY_OPS},
    "date": {"equals", "before", "after", "on_or_before", "on_or_after", "within", *_EMPTY_OPS},
    "checkbox": {"is_checked", "is_not_checked"},
}
# Relative date ranges for `within` (weeks start on Monday).
RANGES = (
    "today",
    "tomorrow",
    "yesterday",
    "this_week",
    "last_week",
    "next_week",
    "this_month",
    "last_month",
    "next_month",
    "past_7_days",
    "next_7_days",
    "past_30_days",
    "next_30_days",
)
# Single days a date operator may name instead of an ISO date.
RELATIVE_DAYS = ("today", "tomorrow", "yesterday")
_ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MAX_CONDITIONS = 20
MAX_SORTS = 5

Scalar = str | float | bool | None


class Condition(ApiModel):
    property: Annotated[str, Field(max_length=64)]
    op: Op
    value: Scalar | list[str] = None


class FilterGroup(ApiModel):
    mode: Literal["and", "or"] = "and"
    conditions: list[Union[Condition, "FilterGroup"]] = Field(default_factory=list, max_length=MAX_CONDITIONS)


class Sort(ApiModel):
    property: Annotated[str, Field(max_length=64)]
    direction: Literal["asc", "desc"] = "asc"


class ViewQuery(ApiModel):
    filter: FilterGroup | None = None
    sorts: list[Sort] = Field(default_factory=list, max_length=MAX_SORTS)


class QueryError(AppError):
    code = "invalid_query"


# ---------------------------------------------------------------------------- values


def options(prop: DbProperty) -> list[dict[str, Any]]:
    raw = prop.config.get("options")
    return [o for o in raw if isinstance(o, dict) and "id" in o] if isinstance(raw, list) else []


def option_id(prop: DbProperty, value: object) -> str | None:
    """An option of a select property by id or (case-insensitive) name."""
    if not isinstance(value, str):
        return None
    opts = options(prop)
    for o in opts:
        if o["id"] == value:
            return str(o["id"])
    lowered = value.strip().lower()
    for o in opts:
        if str(o.get("name", "")).strip().lower() == lowered:
            return str(o["id"])
    return None


def _uuid(value: object) -> str | None:
    try:
        return str(uuid.UUID(str(value)))
    except ValueError:
        return None


def clean_value(prop: DbProperty, value: Any) -> Any:
    """A value fit to store for this property, or QueryError. None clears it."""
    if value is None or value == "" or value == []:
        return None
    bad = QueryError(f"That isn't a valid value for “{prop.name}”.")
    match prop.type:
        case "text" | "ai":
            if not isinstance(value, str):
                raise bad
            return value[:10_000]
        case "url":
            if not isinstance(value, str) or len(value) > 2000:
                raise bad
            return value.strip()
        case "number":
            if isinstance(value, bool):
                raise bad
            try:
                number = float(value)
            except (TypeError, ValueError):
                raise bad from None
            if number != number or number in (float("inf"), float("-inf")):
                raise bad
            return int(number) if number.is_integer() and abs(number) < 2**53 else number
        case "select":
            oid = option_id(prop, value)
            if oid is None:
                raise bad
            return oid
        case "multi_select":
            if not isinstance(value, list):
                raise bad
            ids = [option_id(prop, v) for v in value]
            if any(i is None for i in ids):
                raise bad
            return list(dict.fromkeys(i for i in ids if i))
        case "date":
            if not isinstance(value, str) or not _ISO_DATE.match(value):
                raise bad
            try:
                date.fromisoformat(value)
            except ValueError:
                raise bad from None
            return value
        case "person":
            if not isinstance(value, str) or not value or len(value) > 200:
                raise bad
            return value
        case "checkbox":
            if not isinstance(value, bool):
                raise bad
            return value
        case "relation":
            if not isinstance(value, list) or len(value) > 100:
                raise bad
            ids = [_uuid(v) for v in value]
            if any(i is None for i in ids):
                raise bad
            return list(dict.fromkeys(i for i in ids if i))
    raise bad


def convert_value(prop: DbProperty, value: Any) -> Any:
    """Carry a value over when a property changes type; None when it can't be."""
    if value is None:
        return None
    candidates: list[Any] = [value]
    if isinstance(value, list):
        candidates.append(value[0] if value else None)
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        candidates.append(str(value))
    if isinstance(value, str) and prop.type == "multi_select":
        candidates.append([value])
    if isinstance(value, str) and prop.type == "checkbox":
        candidates.append(value.strip().lower() in ("true", "yes", "1", "x"))
    for candidate in candidates:
        try:
            return clean_value(prop, candidate)
        except QueryError:
            continue
    return None


# ---------------------------------------------------------------------------- dates


def resolve_day(value: str, today: date) -> date:
    if value == "today":
        return today
    if value == "tomorrow":
        return today + timedelta(days=1)
    if value == "yesterday":
        return today - timedelta(days=1)
    return date.fromisoformat(value)


def date_range(name: str, today: date) -> tuple[date, date]:
    """First and last day (inclusive) of a relative range."""
    monday = today - timedelta(days=today.weekday())
    first_of_month = today.replace(day=1)

    def month(first: date) -> tuple[date, date]:
        return first, first.replace(day=calendar.monthrange(first.year, first.month)[1])

    match name:
        case "today" | "tomorrow" | "yesterday":
            day = resolve_day(name, today)
            return day, day
        case "this_week":
            return monday, monday + timedelta(days=6)
        case "last_week":
            return monday - timedelta(days=7), monday - timedelta(days=1)
        case "next_week":
            return monday + timedelta(days=7), monday + timedelta(days=13)
        case "this_month":
            return month(first_of_month)
        case "last_month":
            return month((first_of_month - timedelta(days=1)).replace(day=1))
        case "next_month":
            return month((first_of_month + timedelta(days=32)).replace(day=1))
        case "past_7_days":
            return today - timedelta(days=6), today
        case "next_7_days":
            return today, today + timedelta(days=6)
        case "past_30_days":
            return today - timedelta(days=29), today
        case "next_30_days":
            return today, today + timedelta(days=29)
    raise QueryError(f"Unknown date range “{name}”.")


# ---------------------------------------------------------------------------- checking


def _type_of(prop_id: str, props: dict[str, DbProperty]) -> str:
    if prop_id == TITLE:
        return TITLE
    prop = props.get(prop_id)
    if prop is None:
        raise QueryError("The filter uses a property that doesn't exist.")
    return prop.type


def _check_condition(c: Condition, props: dict[str, DbProperty]) -> Condition:
    kind = _type_of(c.property, props)
    name = "Title" if kind == TITLE else props[c.property].name
    if c.op not in OPS_BY_TYPE[kind]:
        raise QueryError(f"“{name}” can't be filtered with “{c.op.replace('_', ' ')}”.")
    if c.op in _EMPTY_OPS or c.op in ("is_checked", "is_not_checked"):
        return Condition(property=c.property, op=c.op)
    value = c.value
    bad = QueryError(f"The filter on “{name}” needs a valid value.")
    if kind in (TITLE, "text", "url", "ai"):
        if not isinstance(value, str) or not value:
            raise bad
        return Condition(property=c.property, op=c.op, value=value[:500])
    if kind == "number":
        if isinstance(value, bool) or not isinstance(value, (int, float, str)):
            raise bad
        try:
            return Condition(property=c.property, op=c.op, value=float(value))
        except ValueError:
            raise bad from None
    if kind in ("select", "multi_select"):
        oid = option_id(props[c.property], value[0] if isinstance(value, list) and value else value)
        if oid is None:
            raise QueryError(f"“{name}” has no option “{value}”.")
        return Condition(property=c.property, op=c.op, value=oid)
    if kind in ("person", "relation"):
        if not isinstance(value, str) or not value:
            raise bad
        return Condition(property=c.property, op=c.op, value=value)
    # date
    if not isinstance(value, str):
        raise bad
    if c.op == "within":
        if value not in RANGES:
            raise QueryError(f"Unknown date range “{value}”.")
        return Condition(property=c.property, op=c.op, value=value)
    if value not in RELATIVE_DAYS:
        try:
            date.fromisoformat(value)
        except ValueError:
            raise bad from None
    return Condition(property=c.property, op=c.op, value=value)


def _check_group(group: FilterGroup, props: dict[str, DbProperty], depth: int = 0) -> FilterGroup:
    if depth > 1:
        raise QueryError("Filters can be nested only one level deep.")
    out: list[Condition | FilterGroup] = []
    for c in group.conditions:
        out.append(
            _check_group(c, props, depth + 1) if isinstance(c, FilterGroup) else _check_condition(c, props)
        )
    return FilterGroup(mode=group.mode, conditions=out)


def check_query(query: ViewQuery, props: dict[str, DbProperty]) -> ViewQuery:
    """The query with values normalized (option names to ids), or QueryError."""
    for s in query.sorts:
        _type_of(s.property, props)
    total = 0

    def count(g: FilterGroup) -> None:
        nonlocal total
        for c in g.conditions:
            if isinstance(c, FilterGroup):
                count(c)
            else:
                total += 1

    if query.filter is not None:
        count(query.filter)
        if total > MAX_CONDITIONS:
            raise QueryError(f"A filter can have at most {MAX_CONDITIONS} conditions.")
    return ViewQuery(
        filter=_check_group(query.filter, props) if query.filter is not None else None,
        sorts=query.sorts,
    )


# ---------------------------------------------------------------------------- SQL


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _condition_sql(c: Condition, props: dict[str, DbProperty], today: date) -> ColumnElement[bool]:
    kind = _type_of(c.property, props)
    raw = DbRow.values[c.property]
    text = Page.title if kind == TITLE else raw.astext
    value = c.value

    if c.op in _EMPTY_OPS:
        empty = (
            func.nullif(Page.title, "").is_(None)
            if kind == TITLE
            else func.coalesce(raw.astext, "").in_(["", "[]"])
        )
        return empty if c.op == "is_empty" else not_(empty)
    if c.op in ("is_checked", "is_not_checked"):
        checked = func.coalesce(raw.astext.cast(Boolean), false())
        return checked if c.op == "is_checked" else not_(checked)

    if kind in (TITLE, "text", "url", "ai"):
        value = str(value)
        if c.op in ("contains", "not_contains"):
            hit = func.coalesce(text.ilike(f"%{_escape_like(value)}%", escape="\\"), false())
            return hit if c.op == "contains" else not_(hit)
        same = func.coalesce(func.lower(text) == value.lower(), false())
        return same if c.op == "equals" else not_(same)

    if kind == "number":
        value = float(value) if isinstance(value, (int, float, str)) else 0.0
        number = raw.astext.cast(Float)
        compare = {
            "equals": number == value,
            "not_equals": number != value,
            "gt": number > value,
            "gte": number >= value,
            "lt": number < value,
            "lte": number <= value,
        }[c.op]
        if c.op == "not_equals":
            return or_(number.is_(None), compare)
        return func.coalesce(compare, false())

    if kind in ("select", "person"):
        same = func.coalesce(raw.astext == value, false())
        return same if c.op == "equals" else not_(same)

    if kind in ("multi_select", "relation"):
        has = func.coalesce(raw.contains([value]), false())
        return has if c.op == "contains" else not_(has)

    # date: ISO strings compare in date order.
    value = str(value)
    if c.op == "within":
        start, end = date_range(value, today)
        return and_(text >= start.isoformat(), text <= end.isoformat())
    day = resolve_day(value, today).isoformat()
    compare = {
        "equals": text == day,
        "before": text < day,
        "after": text > day,
        "on_or_before": text <= day,
        "on_or_after": text >= day,
    }[c.op]
    return func.coalesce(compare, false())


def filter_sql(group: FilterGroup | None, props: dict[str, DbProperty], today: date) -> ColumnElement[bool]:
    if group is None or not group.conditions:
        return true()
    parts = [
        filter_sql(c, props, today) if isinstance(c, FilterGroup) else _condition_sql(c, props, today)
        for c in group.conditions
    ]
    return and_(*parts) if group.mode == "and" else or_(*parts)


def order_sql(sorts: list[Sort], props: dict[str, DbProperty]) -> list[UnaryExpression[Any]]:
    out: list[UnaryExpression[Any]] = []
    for s in sorts:
        kind = _type_of(s.property, props)
        raw = DbRow.values[s.property]
        key: ColumnElement[Any]
        if kind == TITLE:
            key = func.lower(Page.title)
        elif kind == "number":
            key = raw.astext.cast(Float)
        elif kind == "checkbox":
            key = func.coalesce(raw.astext.cast(Boolean), false())
        elif kind == "select":
            opts = options(props[s.property])
            key = (
                case({o["id"]: i for i, o in enumerate(opts)}, value=raw.astext, else_=None)
                if opts
                else raw.astext
            )
        else:
            key = func.lower(raw.astext)
        out.append((key.desc() if s.direction == "desc" else key.asc()).nulls_last())
    out.extend([Page.position.asc(), Page.id.asc()])
    return out
