"""Database structures: built-in templates, and the format a model fills when it designs one
from a description ("Create a project tracker for a mobile app launch")."""

from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from app.schemas.common import ApiModel

SpecType = Literal["text", "number", "select", "multi_select", "date", "checkbox", "url", "ai"]
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
CellValue = str | float | bool | list[str] | None

# Colours for select options, by meaning when the name says something, otherwise in turn.
_COLORS = ("blue", "green", "yellow", "orange", "purple", "pink", "red", "brown", "gray")
_MEANINGS = {
    "high": "red",
    "urgent": "red",
    "blocked": "red",
    "medium": "yellow",
    "low": "gray",
    "done": "green",
    "complete": "green",
    "completed": "green",
    "read": "green",
    "in progress": "blue",
    "reading": "blue",
    "doing": "blue",
    "not started": "gray",
    "to do": "gray",
    "todo": "gray",
    "to read": "gray",
    "backlog": "gray",
}


def option_color(name: str, index: int) -> str:
    return _MEANINGS.get(name.strip().lower(), _COLORS[index % len(_COLORS)])


class SpecProperty(ApiModel):
    name: Short
    type: SpecType
    options: list[Short] = Field(default_factory=list, max_length=30)
    # AI columns: the instruction for each row.
    prompt: Annotated[str, StringConstraints(max_length=1000)] | None = None

    @model_validator(mode="after")
    def _needs(self) -> "SpecProperty":
        if self.type in ("select", "multi_select") and not self.options:
            raise ValueError(f"select property {self.name!r} needs options")
        if self.type == "ai" and not self.prompt:
            raise ValueError(f"AI property {self.name!r} needs a prompt")
        return self


class SpecRow(ApiModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]
    values: dict[str, CellValue] = Field(default_factory=dict)


class SpecView(ApiModel):
    name: Short
    type: Literal["table", "board", "calendar"]
    group_by: str | None = None
    date_property: str | None = None


class DatabaseSpec(ApiModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    icon: Annotated[str, StringConstraints(max_length=64)] | None = None
    properties: Annotated[list[SpecProperty], Field(max_length=20)]
    rows: list[SpecRow] = Field(default_factory=list, max_length=30)
    views: list[SpecView] = Field(default_factory=list, max_length=5)

    @model_validator(mode="after")
    def _consistent(self) -> "DatabaseSpec":
        names = [p.name.lower() for p in self.properties]
        if len(set(names)) != len(names):
            raise ValueError("property names must be unique")
        by_name = {p.name.lower(): p for p in self.properties}
        for v in self.views:
            if v.type == "board" and (v.group_by or "").lower() not in by_name:
                raise ValueError(f"board view {v.name!r} must group by a select property")
            if v.type == "calendar" and (v.date_property or "").lower() not in by_name:
                raise ValueError(f"calendar view {v.name!r} needs a date property")
        return self


def _spec(data: dict[str, object]) -> DatabaseSpec:
    return DatabaseSpec.model_validate(data)


TEMPLATES: dict[str, tuple[str, str, DatabaseSpec]] = {
    "blank": (
        "Empty database",
        "A table with a status column. Add the columns you need.",
        _spec(
            {
                "title": "Untitled database",
                "icon": "table",
                "properties": [
                    {"name": "Status", "type": "select", "options": ["Not started", "In progress", "Done"]}
                ],
                "views": [{"name": "Table", "type": "table"}],
            }
        ),
    ),
    "papers": (
        "Papers",
        "Research papers with authors, year, reading status and an AI summary.",
        _spec(
            {
                "title": "Papers",
                "icon": "graduation-cap",
                "properties": [
                    {"name": "Authors", "type": "text"},
                    {"name": "Year", "type": "number"},
                    {"name": "Status", "type": "select", "options": ["To read", "Reading", "Read"]},
                    {"name": "Priority", "type": "select", "options": ["High", "Medium", "Low"]},
                    {
                        "name": "Topics",
                        "type": "multi_select",
                        "options": ["Methods", "Survey", "Theory", "Application"],
                    },
                    {"name": "Link", "type": "url"},
                    {
                        "name": "Summary",
                        "type": "ai",
                        "prompt": "Summarize this paper in 2 sentences.",
                    },
                ],
                "views": [
                    {"name": "All papers", "type": "table"},
                    {"name": "Reading board", "type": "board", "group_by": "Status"},
                ],
            }
        ),
    ),
    "projects": (
        "Project tracker",
        "Tasks with status, priority, owner and due dates, on a board and a calendar.",
        _spec(
            {
                "title": "Project tracker",
                "icon": "kanban",
                "properties": [
                    {
                        "name": "Status",
                        "type": "select",
                        "options": ["Not started", "In progress", "Blocked", "Done"],
                    },
                    {"name": "Priority", "type": "select", "options": ["High", "Medium", "Low"]},
                    {"name": "Due", "type": "date"},
                    {"name": "Effort", "type": "number"},
                    {
                        "name": "Tags",
                        "type": "multi_select",
                        "options": ["Design", "Engineering", "Marketing", "Research"],
                    },
                    {"name": "Done", "type": "checkbox"},
                ],
                "views": [
                    {"name": "Board", "type": "board", "group_by": "Status"},
                    {"name": "Table", "type": "table"},
                    {"name": "Calendar", "type": "calendar", "date_property": "Due"},
                ],
            }
        ),
    ),
    "reading": (
        "Reading list",
        "Books and articles to read, with ratings and notes.",
        _spec(
            {
                "title": "Reading list",
                "icon": "book-open",
                "properties": [
                    {"name": "Author", "type": "text"},
                    {"name": "Type", "type": "select", "options": ["Book", "Article", "Podcast", "Video"]},
                    {"name": "Status", "type": "select", "options": ["To read", "Reading", "Read"]},
                    {"name": "Rating", "type": "number"},
                    {"name": "Finished", "type": "date"},
                    {"name": "Link", "type": "url"},
                ],
                "views": [
                    {"name": "All", "type": "table"},
                    {"name": "By status", "type": "board", "group_by": "Status"},
                ],
            }
        ),
    ),
    "meetings": (
        "Meeting notes",
        "One page per meeting, with date, type and an AI list of action items.",
        _spec(
            {
                "title": "Meetings",
                "icon": "calendar-days",
                "properties": [
                    {"name": "Date", "type": "date"},
                    {
                        "name": "Type",
                        "type": "select",
                        "options": ["Standup", "Planning", "Review", "1:1", "External"],
                    },
                    {
                        "name": "Action items",
                        "type": "ai",
                        "prompt": (
                            "List the action items from these notes as short bullet points, or say 'None'."
                        ),
                    },
                ],
                "views": [
                    {"name": "All meetings", "type": "table"},
                    {"name": "Calendar", "type": "calendar", "date_property": "Date"},
                ],
            }
        ),
    ),
}

DESIGN_SYSTEM_PROMPT = """You design databases for a notes app (like Notion databases).
Reply with one JSON object and nothing else, in this shape:
{"title": "...", "properties": [...], "rows": [...], "views": [...]}

- properties: 3 to 10 columns besides the built-in title column. Each is
  {"name": "...", "type": "text|number|select|multi_select|date|checkbox|url|ai",
   "options": [...], "prompt": "..."}.
  select and multi_select need "options" (2 to 8 short names). "ai" columns are filled by an
  AI for each row and need "prompt" (an instruction like "Summarize this in one sentence").
  Don't add a title or name column: every row already has a title.
- rows: 3 to 8 realistic example rows: {"title": "...", "values": {"<property name>": value}}.
  Dates are "YYYY-MM-DD", numbers are numbers, checkboxes true/false, select values are one
  of the options, multi_select values are lists of options. Leave out ai columns.
- views: 1 to 3 of {"name": "...", "type": "table|board|calendar", "group_by": "<select property>",
  "date_property": "<date property>"}. A board needs group_by, a calendar needs date_property."""
