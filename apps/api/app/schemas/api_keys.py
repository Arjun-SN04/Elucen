import uuid
from datetime import datetime
from typing import Annotated

from pydantic import Field, StringConstraints

from app.schemas.chat import Citation
from app.schemas.common import ApiModel


class ApiKeyCreate(ApiModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class ApiKeyOut(ApiModel):
    id: uuid.UUID
    name: str
    prefix: str
    created_by: str
    created_at: datetime
    last_used_at: datetime | None
    revoked_at: datetime | None


class ApiKeyCreated(ApiKeyOut):
    # The full key. It's shown only this once.
    key: str


class AskIn(ApiModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    # Continue an earlier conversation (from a previous answer's `conversation_id`).
    conversation_id: uuid.UUID | None = None
    # Limit a new conversation to these sources. Ignored when continuing a conversation.
    source_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)
    web_search: bool = False


class AskOut(ApiModel):
    answer: str
    citations: list[Citation]
    conversation_id: uuid.UUID
    message_id: uuid.UUID
    model: str


class WhoAmIOut(ApiModel):
    workspace_id: uuid.UUID
    workspace_name: str
    key_name: str
    key_prefix: str
    role: str
