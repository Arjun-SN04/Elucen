import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints

from app.db.models import Conversation, Feedback, Message, MessageRole
from app.schemas.common import ApiModel

ConversationTitle = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
SourceScope = Annotated[list[uuid.UUID], Field(max_length=200)]


class ConversationCreate(ApiModel):
    title: ConversationTitle | None = None
    # Limit answers to these sources; omit or null for all sources.
    source_ids: SourceScope | None = None


class ConversationUpdate(ApiModel):
    title: ConversationTitle | None = None
    source_ids: SourceScope | None = None


class ConversationOut(ApiModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    title: str
    source_ids: list[uuid.UUID] | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def build(cls, conversation: Conversation) -> "ConversationOut":
        scope = conversation.source_scope
        return cls(
            id=conversation.id,
            workspace_id=conversation.workspace_id,
            title=conversation.title,
            source_ids=[uuid.UUID(s) for s in scope] if scope is not None else None,
            created_at=conversation.created_at,
            updated_at=conversation.updated_at,
        )


class Citation(ApiModel):
    marker: int
    # Null for web citations, which point at `url` instead of a workspace source.
    chunk_id: uuid.UUID | None = None
    source_id: uuid.UUID | None = None
    source_title: str
    source_type: str = Field(description='A source type, or "web" for a web search result.')
    locator: dict[str, Any]
    quote: str
    url: str | None = None


class MessageOut(ApiModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    role: MessageRole
    content: str
    citations: list[Citation]
    model: str | None
    tokens_in: int | None
    tokens_out: int | None
    latency_ms: int | None
    feedback: Feedback | None
    suggestions: list[str] = Field(default_factory=list, description="Follow-up questions for an answer.")
    created_at: datetime

    @classmethod
    def build(cls, message: Message) -> "MessageOut":
        return cls.model_validate(message)


class ConversationDetail(ConversationOut):
    messages: list[MessageOut]


class MessageCreate(ApiModel):
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    web_search: bool = Field(default=False, description="Also search the web for this answer.")


class RegenerateIn(ApiModel):
    web_search: bool = Field(default=False, description="Also search the web for the new answer.")


class FeedbackIn(ApiModel):
    feedback: Literal["up", "down"] | None
