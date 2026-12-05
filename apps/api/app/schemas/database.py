import uuid
from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import ConfigDict, Field, StringConstraints

from app.db.models import DbProperty, DbView
from app.schemas.common import ApiModel
from app.schemas.page import Icon, PageOut, PageRef, PageTitle
from app.services.db_query import FilterGroup, PropertyType, Sort, ViewQuery

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
ViewType = Literal["table", "board", "calendar"]
Question = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=500)]


class SelectOption(ApiModel):
    id: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    color: Annotated[str, StringConstraints(max_length=20)] = "gray"


class PropertyConfigIn(ApiModel):
    """Settings by type: options (select, multi_select), database_id (relation), prompt and
    auto_update (ai), format (number)."""

    options: Annotated[list[SelectOption], Field(max_length=100)] | None = None
    database_id: uuid.UUID | None = None
    prompt: Annotated[str, StringConstraints(max_length=2000)] | None = None
    auto_update: bool | None = None
    format: Literal["number", "percent", "dollar", "euro", "rupee"] | None = None


class AIRun(ApiModel):
    status: Literal["running", "done", "failed"]
    done: int
    total: int
    failed: int = 0
    started_at: datetime | None = None


class PropertyOut(ApiModel):
    id: uuid.UUID
    name: str
    type: PropertyType
    config: dict[str, Any]
    position: str

    @classmethod
    def build(cls, prop: DbProperty) -> "PropertyOut":
        return cls.model_validate(prop)


class PropertyCreate(ApiModel):
    name: Name
    type: PropertyType
    config: PropertyConfigIn = PropertyConfigIn()
    # Insert after this property (None = last).
    after_id: uuid.UUID | None = None


class PropertyUpdate(ApiModel):
    name: Name | None = None
    type: PropertyType | None = None
    config: PropertyConfigIn | None = None


class PropertyMove(ApiModel):
    after_id: uuid.UUID | None = None
    before_id: uuid.UUID | None = None


class ViewConfig(ApiModel):
    # Responses always carry every field (so clients needn't handle missing ones).
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    filter: FilterGroup | None = None
    sorts: list[Sort] = Field(default_factory=list, max_length=5)
    # board: the select property whose options are the columns.
    group_by: str | None = None
    # calendar: the date property that places rows on days.
    date_property: str | None = None
    # Property ids hidden in this view, display order, and column widths (table).
    hidden: list[str] = Field(default_factory=list, max_length=200)
    order: list[str] = Field(default_factory=list, max_length=200)
    widths: dict[str, Annotated[int, Field(ge=60, le=1200)]] = Field(default_factory=dict)


class ViewOut(ApiModel):
    id: uuid.UUID
    name: str
    type: ViewType
    config: ViewConfig
    position: str

    @classmethod
    def build(cls, view: DbView) -> "ViewOut":
        return cls.model_validate(view)


class ViewCreate(ApiModel):
    name: Name
    type: ViewType
    config: ViewConfig = ViewConfig()


class ViewUpdate(ApiModel):
    name: Name | None = None
    type: ViewType | None = None
    config: ViewConfig | None = None


class DatabaseOut(ApiModel):
    page: PageOut
    properties: list[PropertyOut]
    views: list[ViewOut]


class RowOut(ApiModel):
    id: uuid.UUID
    title: str
    icon: str | None
    position: str
    values: dict[str, Any]
    # AI cells that failed to fill, by property id.
    ai_errors: dict[str, str]
    created_by: str
    created_at: datetime
    updated_at: datetime


class RowsOut(ApiModel):
    rows: list[RowOut]
    # Titles of pages that relation cells point to.
    pages: dict[str, PageRef]


class RowCreate(ApiModel):
    title: PageTitle = ""
    icon: Icon | None = None
    values: dict[str, Any] = Field(default_factory=dict)


class RowUpdate(ApiModel):
    title: PageTitle | None = None
    # Merged into the row's values; null clears a value.
    values: dict[str, Any] | None = None
    # Reorder: put the row between these neighbours.
    after_id: uuid.UUID | None = None
    before_id: uuid.UUID | None = None


class RowQueryIn(ApiModel):
    query: ViewQuery = ViewQuery()
    # The viewer's local date, for "today" and "this week". Defaults to the server's date.
    today: date | None = None


class AskIn(ApiModel):
    question: Question
    today: date | None = None


class AskOut(ApiModel):
    query: ViewQuery
    explanation: str
    rows: RowsOut


class FillIn(ApiModel):
    # Only rows whose cell is empty or whose inputs changed (False = every row).
    only_missing: bool = True


class FillOut(ApiModel):
    total: int


class DatabaseCreate(ApiModel):
    parent_id: uuid.UUID | None = None
    title: PageTitle | None = None
    # A built-in template id, or a description for the model to design from. Neither = blank.
    template: Annotated[str, StringConstraints(max_length=40)] | None = None
    prompt: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)] | None = (
        None
    )


class TemplateOut(ApiModel):
    id: str
    name: str
    description: str
    icon: str
