"""AI inside pages: rewrite or continue text, draft a cited section from sources, and answer
questions about a page. Each streams events: `token`* then `done` (draft also sends
`citations`), or `error`."""

import re
import uuid
from collections.abc import AsyncIterator
from typing import Any, Literal

import structlog
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.models import PageContent, UsageEvent, UsageKind
from app.llm.client import ChatMessage, LLMError, StreamResult
from app.llm.prompts import PAGE_ASK, PAGE_DRAFT, PAGE_WRITE, load_prompt
from app.llm.services import AIServices
from app.rag.prompting import (
    _neutralise,
    citation_payload,
    format_context,
    normalize_markers,
    resolve_all_citations,
    tidy_dashes,
)
from app.rag.retrieval import RetrievalParams, retrieve
from app.services.chat import AnswerEvent

__all__ = ["AnswerEvent", "ask", "draft", "write"]

log = structlog.get_logger(__name__)

WriteAction = Literal[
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
_INSTRUCTIONS: dict[str, str] = {
    "improve": "Improve the writing: clearer, more natural and better organised, same meaning and length.",
    "fix": "Fix spelling, grammar and punctuation only. Change nothing else.",
    "shorten": "Make it about half as long, keeping every key point.",
    "expand": "Expand it with more detail and explanation, about twice as long, without inventing facts.",
    "summarize": "Summarise it in a few sentences or a short bullet list.",
    "list": "Turn it into a clear bullet list.",
    "table": "Turn it into a Markdown table with sensible columns.",
    "continue": (
        "Continue writing from where the text ends, in the same style and voice, for one or two "
        "paragraphs. Return only the new text."
    ),
}
PAGE_CHARS = 24_000
TEXT_CHARS = 12_000


def write_messages(
    action: str, text: str, *, language: str | None, tone: str | None, instruction: str | None
) -> list[ChatMessage]:
    if action == "translate":
        task = f"Translate it into {language or 'English'}."
    elif action == "tone":
        task = f"Rewrite it in a {tone or 'professional'} tone, same meaning."
    elif action == "custom":
        task = f"Do this: {(instruction or '').strip()[:500]}"
    else:
        task = _INSTRUCTIONS[action]
    return [
        ChatMessage("system", load_prompt(PAGE_WRITE)),
        ChatMessage("user", f"Task: {task}\n\n<text>\n{_neutralise(text[-TEXT_CHARS:])}\n</text>"),
    ]


def _usage(workspace_id: uuid.UUID, user_id: str, result: StreamResult) -> UsageEvent:
    return UsageEvent(
        workspace_id=workspace_id,
        user_id=user_id,
        kind=UsageKind.chat,
        model=result.model,
        tokens_in=result.tokens_in,
        tokens_out=result.tokens_out,
    )


async def _stream(
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    messages: list[ChatMessage],
    workspace_id: uuid.UUID,
    user_id: str,
) -> AsyncIterator[AnswerEvent]:
    result = StreamResult()
    try:
        async for delta in ai.chat.stream(messages, result, max_tokens=2500):
            yield AnswerEvent("token", {"text": delta})
    except LLMError as exc:
        yield AnswerEvent("error", {"message": str(exc)})
        return
    async with sessionmaker() as session:
        session.add(_usage(workspace_id, user_id, result))
        await session.commit()
    yield AnswerEvent("done", {"text": _clean(result.text)})


# gpt-oss sometimes adds its own reference marks (【Page title】 or 【1†L2-L4】). Drafts turn
# numbered ones into [n] (normalize_markers) before this; anything left is noise.
_REF_MARK = re.compile("\\s?[\u3010][^\u3011]{0,120}[\u3011]")


def _clean(text: str) -> str:
    return tidy_dashes(_REF_MARK.sub("", normalize_markers(text.strip())))


async def write(
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    *,
    workspace_id: uuid.UUID,
    user_id: str,
    action: str,
    text: str,
    language: str | None = None,
    tone: str | None = None,
    instruction: str | None = None,
) -> AsyncIterator[AnswerEvent]:
    messages = write_messages(action, text, language=language, tone=tone, instruction=instruction)
    async for event in _stream(sessionmaker, ai, messages, workspace_id, user_id):
        yield event


async def ask(
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    *,
    workspace_id: uuid.UUID,
    user_id: str,
    page_id: uuid.UUID,
    title: str,
    question: str,
    history: list[dict[str, str]],
) -> AsyncIterator[AnswerEvent]:
    async with sessionmaker() as session:
        content = await session.get(PageContent, page_id)
    text = (content.plain_text if content else "")[:PAGE_CHARS]
    messages = [
        ChatMessage("system", load_prompt(PAGE_ASK)),
        ChatMessage("user", f'<page title="{_neutralise(title)}">\n{_neutralise(text)}\n</page>'),
        ChatMessage("assistant", "I've read the page. What would you like to know?"),
        *[
            ChatMessage(m["role"], m["content"][:2000])
            for m in history[-6:]
            if m.get("role") in ("user", "assistant")
        ],
        ChatMessage("user", question),
    ]
    async for event in _stream(sessionmaker, ai, messages, workspace_id, user_id):
        yield event


async def draft(
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    *,
    workspace_id: uuid.UUID,
    user_id: str,
    prompt: str,
    source_ids: list[uuid.UUID] | None,
    params: RetrievalParams,
) -> AsyncIterator[AnswerEvent]:
    """A section written from the workspace's sources, with citations like chat answers."""
    try:
        async with sessionmaker() as session, session.begin():
            items, embed_tokens = await retrieve(
                session,
                workspace_id=workspace_id,
                viewer_id=user_id,
                query=prompt,
                embedder=ai.embedder,
                reranker=ai.reranker,
                source_ids=source_ids,
                params=params,
            )
            session.add(
                UsageEvent(
                    workspace_id=workspace_id,
                    user_id=user_id,
                    kind=UsageKind.embed,
                    model=ai.embedder.model,
                    tokens_in=embed_tokens,
                )
            )
    except Exception:
        log.exception("draft_retrieval_failed")
        yield AnswerEvent("error", {"message": "Couldn't search your sources. Please try again."})
        return
    yield AnswerEvent("retrieval", {"candidates": [citation_payload(i) for i in items]})
    messages = [
        ChatMessage("system", load_prompt(PAGE_DRAFT)),
        ChatMessage("user", f"{format_context(items)}\n\nWrite this section: {prompt}"),
    ]
    text = ""
    async for event in _stream(sessionmaker, ai, messages, workspace_id, user_id):
        if event.event == "done":
            text = normalize_markers(event.data["text"])
            citations: list[dict[str, Any]] = resolve_all_citations(text, items, [], {})
            yield AnswerEvent("citations", {"citations": citations})
            yield AnswerEvent("done", {"text": text})
        else:
            yield event
