import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints

from app.db.models import Favorite, Page, PageVersion
from app.schemas.common import ApiModel

PageTitle = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
Icon = Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)]
Cover = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=600, pattern=r"^(gradient|asset):.+$")
]


class PageOut(ApiModel):
    id: uuid.UUID
    parent_id: uuid.UUID | None
    title: str
    icon: str | None
    cover: str | None
    position: str
    kind: Literal["page", "database", "database_row"]
    visibility: Literal["private", "workspace", "public"]
    created_by: str
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None

    @classmethod
    def build(cls, page: Page) -> "PageOut":
        return cls.model_validate(page)


class PageRef(ApiModel):
    id: uuid.UUID
    title: str
    icon: str | None

    @classmethod
    def build(cls, page: Page) -> "PageRef":
        return cls.model_validate(page)


class PageDetailOut(PageOut):
    # The secret in the public link, while the page is public.
    share_token: str | None
    doc: dict[str, Any]
    content_updated_at: datetime
    ancestors: list[PageRef]
    backlinks: list[PageRef]


class PageCreate(ApiModel):
    parent_id: uuid.UUID | None = None
    title: PageTitle = ""
    icon: Icon | None = None
    # A starting document, e.g. from a template.
    doc: dict[str, Any] | None = None


class PageUpdate(ApiModel):
    title: PageTitle | None = None
    icon: Icon | None = None
    cover: Cover | None = None


class PageSharingIn(ApiModel):
    visibility: Literal["private", "workspace", "public"]


class PageSharingOut(ApiModel):
    visibility: Literal["private", "workspace", "public"]
    share_token: str | None

    @classmethod
    def build(cls, page: Page) -> "PageSharingOut":
        return cls.model_validate(page)


class PublicPageOut(ApiModel):
    """A page as anyone with its public link sees it (read-only)."""

    title: str
    icon: str | None
    # "gradient:<name>", or null; an uploaded cover comes as cover_url instead.
    cover: str | None
    cover_url: str | None
    # Images carry a short-lived `src`.
    doc: dict[str, Any]
    updated_at: datetime
    workspace_name: str


class PageContentIn(ApiModel):
    doc: dict[str, Any]


class PageContentOut(ApiModel):
    content_updated_at: datetime


class PageMove(ApiModel):
    parent_id: uuid.UUID | None = None
    # Place the page directly after / before these siblings (both optional).
    after_id: uuid.UUID | None = None
    before_id: uuid.UUID | None = None


class PageVersionOut(ApiModel):
    id: uuid.UUID
    title: str
    reason: str
    created_by: str
    created_at: datetime

    @classmethod
    def build(cls, version: PageVersion) -> "PageVersionOut":
        return cls.model_validate(version)


class PageVersionDetail(PageVersionOut):
    doc: dict[str, Any] = Field(validation_alias="doc_json")


class FavoriteOut(ApiModel):
    target_type: Literal["page", "source"]
    target_id: uuid.UUID
    created_at: datetime

    @classmethod
    def build(cls, favorite: Favorite) -> "FavoriteOut":
        return cls.model_validate(favorite)


class AssetUploadIn(ApiModel):
    filename: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    content_type: Literal["image/png", "image/jpeg", "image/gif", "image/webp"]
    size_bytes: int = Field(gt=0, le=10 * 1024 * 1024)


class AssetUploadOut(ApiModel):
    upload_url: str
    key: str


class AssetUrlOut(ApiModel):
    url: str
