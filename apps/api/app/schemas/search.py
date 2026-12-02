import uuid
from typing import Any

from app.schemas.common import ApiModel


class PageHit(ApiModel):
    id: uuid.UUID
    title: str
    icon: str | None
    snippet: str


class SourceHit(ApiModel):
    id: uuid.UUID
    title: str
    type: str


class PassageHit(ApiModel):
    chunk_id: uuid.UUID
    source_id: uuid.UUID
    source_title: str
    source_type: str
    locator: dict[str, Any]
    snippet: str


class ConversationHit(ApiModel):
    id: uuid.UUID
    title: str


class SearchOut(ApiModel):
    pages: list[PageHit]
    sources: list[SourceHit]
    passages: list[PassageHit]
    conversations: list[ConversationHit]
