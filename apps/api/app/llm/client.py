"""Chat completion over LiteLLM with a fallback chain, plus a deterministic fake.

Fallback happens only before the first token is produced; once an answer has started
streaming, an error ends it (switching models mid-answer would produce a garbled reply).
"""

import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Protocol

import litellm
import structlog

from app.llm.fake_studio import fake_studio
from app.llm.models import api_key_for

log = structlog.get_logger(__name__)

litellm.suppress_debug_info = True
litellm.drop_params = True  # ignore params a provider doesn't support instead of failing


class LLMError(Exception):
    """Every configured model failed. The message is safe to show to users."""


@dataclass
class ChatMessage:
    role: str
    content: str

    def to_dict(self) -> dict[str, str]:
        return {"role": self.role, "content": self.content}


@dataclass
class StreamResult:
    """Filled in while streaming; read after the stream ends."""

    model: str = ""
    tokens_in: int = 0
    tokens_out: int = 0
    text_parts: list[str] = field(default_factory=list)

    @property
    def text(self) -> str:
        return "".join(self.text_parts)


class ChatModel(Protocol):
    def stream(
        self, messages: list[ChatMessage], result: StreamResult, *, max_tokens: int = 1500
    ) -> AsyncIterator[str]: ...

    async def complete(self, messages: list[ChatMessage], *, max_tokens: int = 400) -> StreamResult: ...


class LiteLLMChat:
    def __init__(
        self,
        models: list[str],
        *,
        api_keys: dict[str, str],
        temperature: float = 0.2,
        reasoning_effort: str | None = "low",
    ) -> None:
        if not models:
            raise ValueError("At least one chat model is required.")
        self.models = models
        self._keys = api_keys
        self._temperature = temperature
        # Reasoning models (e.g. gpt-oss) otherwise spend the whole token budget thinking and
        # return empty answers. Providers that don't support it drop it (litellm.drop_params).
        self._reasoning_effort = reasoning_effort

    def _kwargs(self, model: str, messages: list[ChatMessage], max_tokens: int) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": [m.to_dict() for m in messages],
            "temperature": self._temperature,
            "max_tokens": max_tokens,
            "timeout": 60,
        }
        if self._reasoning_effort:
            kwargs["reasoning_effort"] = self._reasoning_effort
        key = api_key_for(model, self._keys)
        if key:
            kwargs["api_key"] = key
        return kwargs

    async def stream(
        self, messages: list[ChatMessage], result: StreamResult, *, max_tokens: int = 1500
    ) -> AsyncIterator[str]:
        last_error: Exception | None = None
        for model in self.models:
            started = False
            try:
                response = await litellm.acompletion(
                    **self._kwargs(model, messages, max_tokens),
                    stream=True,
                    stream_options={"include_usage": True},
                )
                result.model = model
                async for chunk in response:
                    usage = getattr(chunk, "usage", None)
                    if usage:
                        result.tokens_in = int(getattr(usage, "prompt_tokens", 0) or 0)
                        result.tokens_out = int(getattr(usage, "completion_tokens", 0) or 0)
                    choices = getattr(chunk, "choices", None) or []
                    delta = choices[0].delta.content if choices and choices[0].delta else None
                    if delta:
                        started = True
                        result.text_parts.append(delta)
                        yield delta
                return
            except Exception as exc:  # any provider error: try the next model
                if started:
                    log.warning("llm_stream_interrupted", model=model, error=str(exc))
                    raise LLMError("The answer was interrupted. Try regenerating it.") from exc
                log.warning("llm_fallback", model=model, error=str(exc))
                last_error = exc
        raise LLMError("The AI model is unavailable right now. Please try again.") from last_error

    async def complete(self, messages: list[ChatMessage], *, max_tokens: int = 400) -> StreamResult:
        last_error: Exception | None = None
        for model in self.models:
            try:
                response = await litellm.acompletion(**self._kwargs(model, messages, max_tokens))
            except Exception as exc:  # any provider error: try the next model
                log.warning("llm_fallback", model=model, error=str(exc))
                last_error = exc
                continue
            usage = getattr(response, "usage", None)
            content = response.choices[0].message.content or ""
            return StreamResult(
                model=model,
                tokens_in=int(getattr(usage, "prompt_tokens", 0) or 0),
                tokens_out=int(getattr(usage, "completion_tokens", 0) or 0),
                text_parts=[content],
            )
        raise LLMError("The AI model is unavailable right now. Please try again.") from last_error


# ---------------------------------------------------------------------------- fake


_CONTEXT_ITEM = re.compile(r"<source id=\"(\d+)\"[^>]*>\n(.*?)\n</source>", re.DOTALL)
_WORD = re.compile(r"[a-z0-9]+")
_STOP = frozenset(
    [
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "for",
        "from",
        "in",
        "is",
        "it",
        "of",
        "on",
        "or",
        "that",
        "the",
        "this",
        "to",
        "was",
        "what",
        "with",
    ]
)


_SCHEMA_LINE = re.compile(
    r'^- "(?P<name>[^"]+)" \(id: (?P<id>[^,]+), type: (?P<type>\w+)(?:, options: (?P<options>.*))?\)$', re.M
)


def _fake_database_query(prompt: str) -> str:
    """A crude stand-in for the model in "ask your database": option names and a few date
    phrases found in the question become conditions."""
    question = prompt.rsplit("Question:", 1)[-1].lower()
    conditions: list[dict[str, Any]] = []
    dates = []
    for m in _SCHEMA_LINE.finditer(prompt):
        if m["type"] == "select" and m["options"]:
            for option in m["options"].split(", "):
                if re.search(rf"\b{re.escape(option.lower())}\b", question):
                    conditions.append({"property": m["id"], "op": "equals", "value": option})
                    break
        if m["type"] == "date":
            dates.append(m["id"])
    if dates:
        for phrase, op, value in (
            ("this week", "within", "this_week"),
            ("next week", "within", "next_week"),
            ("this month", "within", "this_month"),
            ("overdue", "before", "today"),
            ("today", "equals", "today"),
        ):
            if phrase in question:
                conditions.append({"property": dates[0], "op": op, "value": value})
                break
    if not conditions:
        return json.dumps(
            {"filter": None, "sorts": [], "explanation": "Nothing in the question matches a property."}
        )
    return json.dumps(
        {"filter": {"mode": "and", "conditions": conditions}, "sorts": [], "explanation": "Matching rows"}
    )


def _stem(word: str) -> str:
    # Crude stemming by truncation; words with digits (ids, years) are kept whole.
    return word if any(ch.isdigit() for ch in word) else word[:6]


def _words(text: str) -> set[str]:
    return {_stem(w) for w in _WORD.findall(text.lower()) if w not in _STOP}


class FakeChat:
    """Deterministic model for tests and `LLM_FAKE=true`.

    Answers with the context sentence that shares the most words with the question and
    cites it, or says it couldn't find the answer when nothing overlaps.
    """

    model = "fake/chat"

    def _answer(self, messages: list[ChatMessage]) -> str:
        system = "\n".join(m.content for m in messages if m.role == "system")
        studio = fake_studio(system, messages[-1].content)
        if studio is not None:
            return studio
        if "standalone question" in system:
            return messages[-1].content.rsplit("Follow-up question:", 1)[-1].strip()
        if "writing assistant inside a document editor" in system:
            body = messages[-1].content.split("<text>", 1)[-1].split("</text>", 1)[0].strip()
            return f"Rewritten: {body[:200]}" if body else "Continued text."
        if "questions about the document the user has open" in system:
            page = (
                messages[1].content.split(">", 1)[-1].split("</page>", 1)[0].strip()
                if len(messages) > 1
                else ""
            )
            first = page.split(".")[0].strip()
            return f"From this page: {first}." if first else "This page is empty."
        if "one cell of an AI column" in system:
            row = messages[-1].content.split("<row>", 1)[-1].split("</row>", 1)[0]
            text = row.split("Page text:", 1)[-1] if "Page text:" in row else row
            first = next((s.strip() for s in re.split(r"(?<=[.!?\n])\s+", text) if len(s.strip()) > 3), "")
            return f"AI: {first[:160]}"
        if "turn a question about a database into a filter" in system:
            return _fake_database_query(messages[-1].content)
        if "You design databases" in system:
            topic = messages[-1].content.strip().rstrip(".")[:60] or "Tracker"
            return json.dumps(
                {
                    "title": topic[:1].upper() + topic[1:],
                    "properties": [
                        {
                            "name": "Status",
                            "type": "select",
                            "options": ["Not started", "In progress", "Done"],
                        },
                        {"name": "Priority", "type": "select", "options": ["High", "Medium", "Low"]},
                        {"name": "Due", "type": "date"},
                    ],
                    "rows": [
                        {"title": "Plan the work", "values": {"Status": "Done", "Priority": "High"}},
                        {"title": "Do the work", "values": {"Status": "In progress", "Priority": "Medium"}},
                    ],
                    "views": [
                        {"name": "Board", "type": "board", "group_by": "Status"},
                        {"name": "Table", "type": "table"},
                    ],
                }
            )
        if "live web search" in system:
            asked = messages[-1].content.lower()
            return "YES" if any(w in asked for w in ("latest", "today", "current", "news", "price")) else "NO"
        if "chatting with you directly" in system:
            question = messages[-1].content.rsplit("Question:", 1)[-1].strip()
            cited = _CONTEXT_ITEM.findall(messages[-1].content)
            if cited:
                marker, body = cited[0]
                return f"From the web: {body.strip().split('. ')[0].rstrip('.')}. [{marker}]"
            return f"Here's what I know about {question.rstrip('?')}."
        if "You summarize a document" in system:
            excerpt = messages[-1].content.split("<excerpt>", 1)[-1]
            first = next((s.strip() for s in re.split(r"(?<=[.!?])\s+", excerpt) if len(s.strip()) > 20), "")
            return f"A document about {first[:120].rstrip('.')}."
        if "what the user might ask next" in system:
            return (
                "What else do the sources say about this?\n"
                "Where is this discussed in more detail?\n"
                "Are there any exceptions?"
            )
        if "starter questions" in system:
            return "What is this source about?\nWhat are the key points?\nWhat conclusions does it reach?"
        question = messages[-1].content
        q_words = _words(question.rsplit("Question:", 1)[-1])
        sentences = [
            (marker, sentence.strip(), _words(sentence))
            for marker, body in _CONTEXT_ITEM.findall(question)
            for sentence in re.split(r"(?<=[.!?])\s+", body)
        ]
        # Rare words count more (a crude IDF), so "Marker007" beats "page".
        frequency: dict[str, int] = {}
        for _, _, words in sentences:
            for word in words:
                frequency[word] = frequency.get(word, 0) + 1
        best: tuple[float, str, str] = (0.0, "", "")
        for marker, sentence, words in sentences:
            score = sum(1.0 / frequency[w] for w in q_words & words)
            if score > best[0]:
                best = (score, marker, sentence)
        if best[0] == 0:
            return "I couldn't find this in your sources. Try adding a source that covers this topic."
        return f"According to your sources, {best[2]} [{best[1]}]"

    async def stream(
        self, messages: list[ChatMessage], result: StreamResult, *, max_tokens: int = 1500
    ) -> AsyncIterator[str]:
        result.model = self.model
        answer = self._answer(messages)
        result.tokens_in = sum(len(m.content.split()) for m in messages)
        for piece in re.findall(r"\S+\s*", answer):
            result.text_parts.append(piece)
            result.tokens_out += 1
            yield piece

    async def complete(self, messages: list[ChatMessage], *, max_tokens: int = 400) -> StreamResult:
        answer = self._answer(messages)
        return StreamResult(
            model=self.model,
            tokens_in=sum(len(m.content.split()) for m in messages),
            tokens_out=len(answer.split()),
            text_parts=[answer],
        )
