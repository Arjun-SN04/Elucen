import uuid
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.common import ApiModel

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)]


class PageWriteIn(ApiModel):
    action: Literal[
        "improve",
        "fix",
        "shorten",
        "expand",
        "summarize",
        "list",
        "table",
        "translate",
        "tone",
        "continue",
        "custom",
    ]
    # The selected text, or (for "continue") the text before the cursor.
    text: Annotated[str, StringConstraints(max_length=40_000)]
    language: ShortText | None = None
    tone: ShortText | None = None
    instruction: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


class PageDraftIn(ApiModel):
    prompt: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    source_ids: Annotated[list[uuid.UUID], Field(max_length=200)] | None = None


class HistoryTurn(ApiModel):
    role: Literal["user", "assistant"]
    content: Annotated[str, StringConstraints(max_length=8000)]


class PageAskIn(ApiModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    history: Annotated[list[HistoryTurn], Field(max_length=20)] = Field(default_factory=list)
