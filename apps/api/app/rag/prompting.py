"""Prompt assembly and citation handling for answers (docs/RAG.md, "Generation").

Source text is untrusted: it is wrapped in <source> delimiters, and anything in it that
looks like a delimiter is neutralised so a document can't close the block early.
"""

import re
import uuid
from bisect import bisect_right
from dataclasses import dataclass
from html import escape
from typing import Any

from app.llm.client import ChatMessage
from app.llm.prompts import (
    ANSWER,
    ANSWER_WEB,
    CONDENSE,
    FOLLOWUP,
    GENERAL,
    NEEDS_WEB,
    SUGGEST,
    SUMMARY,
    load_prompt,
)
from app.rag.retrieval import ContextItem
from app.rag.web_search import WebResult

QUOTE_CHARS = 280
HISTORY_MESSAGES = 6
HISTORY_CHARS = 1500

_DELIMITER = re.compile(r"<\s*/?\s*(sources?|question|answer)\b", re.IGNORECASE)
_MARKER = re.compile(r"\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]")


@dataclass(frozen=True)
class HistoryMessage:
    role: str
    content: str


@dataclass(frozen=True)
class WebItem:
    """A web search result in the prompt context, numbered after the workspace passages."""

    marker: int
    result: WebResult


@dataclass(frozen=True)
class AnswerStyle:
    """Workspace answer preferences (app.schemas.workspace.AnswerSettings)."""

    length: str = "balanced"
    language: str = "auto"


_LENGTH_RULES = {
    "brief": "Keep answers short: two or three sentences, or a few bullets.",
    "detailed": (
        "Give thorough answers: explain context and nuance, and use bullets or short sections when helpful."
    ),
}


def style_instructions(style: AnswerStyle | None) -> str:
    if style is None:
        return ""
    lines = []
    if style.length in _LENGTH_RULES:
        lines.append(_LENGTH_RULES[style.length])
    if style.language and style.language.lower() != "auto":
        # The language name is workspace-controlled text; keep it to a short, quoted value.
        language = re.sub(r"[^\w\s()-]", "", style.language)[:40].strip()
        if language:
            lines.append(f'Write the answer in "{language}", whatever language the question or sources use.')
    return ("\n\nWorkspace preferences:\n- " + "\n- ".join(lines)) if lines else ""


def web_items(results: list[WebResult], first_marker: int) -> list[WebItem]:
    return [WebItem(marker=first_marker + i, result=r) for i, r in enumerate(results)]


def location_label(locator: dict[str, Any]) -> str:
    """Human-readable location: "p. 3", "pp. 3-4", "12:05" or a heading path."""
    page, page_end = locator.get("page"), locator.get("page_end")
    if page is not None:
        return f"pp. {page}-{page_end}" if page_end and page_end != page else f"p. {page}"
    start = locator.get("start_ms")
    if start is not None:
        seconds = int(start) // 1000
        hours, rem = divmod(seconds, 3600)
        minutes, secs = divmod(rem, 60)
        return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes}:{secs:02d}"
    heading = locator.get("heading_path")
    if heading:
        return " > ".join(heading)
    return ""


def _neutralise(text: str) -> str:
    return _DELIMITER.sub(lambda m: m.group(0).replace("<", "&lt;"), text)


def format_context(items: list[ContextItem], web: list[WebItem] | None = None) -> str:
    web = web or []
    if not items and not web:
        return "<sources>\n(no relevant sources were found)\n</sources>"
    blocks = []
    for item in items:
        title = escape(item.source_title, quote=True)
        location = escape(location_label(item.locator), quote=True)
        blocks.append(
            f'<source id="{item.marker}" title="{title}" location="{location}">\n'
            f"{_neutralise(item.content)}\n</source>"
        )
    for w in web:
        title = escape(w.result.title, quote=True)
        location = escape(w.result.domain, quote=True)
        blocks.append(
            f'<source id="{w.marker}" kind="web" title="{title}" location="{location}">\n'
            f"{_neutralise(w.result.content)}\n</source>"
        )
    return "<sources>\n" + "\n\n".join(blocks) + "\n</sources>"


def _history(history: list[HistoryMessage]) -> list[ChatMessage]:
    recent = history[-HISTORY_MESSAGES:]
    messages = []
    for message in recent:
        content = _MARKER.sub("", message.content).strip()
        if len(content) > HISTORY_CHARS:
            content = content[:HISTORY_CHARS] + "…"
        messages.append(ChatMessage(role=message.role, content=content))
    return messages


def answer_messages(
    question: str,
    items: list[ContextItem],
    history: list[HistoryMessage],
    *,
    web: list[WebItem] | None = None,
    style: AnswerStyle | None = None,
) -> list[ChatMessage]:
    user = f"{format_context(items, web)}\n\nQuestion: {question}"
    system = load_prompt(ANSWER_WEB if web is not None else ANSWER) + style_instructions(style)
    return [ChatMessage("system", system), *_history(history), ChatMessage("user", user)]


def general_messages(
    question: str,
    history: list[HistoryMessage],
    *,
    web: list[WebItem] | None = None,
    style: AnswerStyle | None = None,
) -> list[ChatMessage]:
    """General chat: the model's own knowledge, plus web results when there are any."""
    user = f"{format_context([], web)}\n\nQuestion: {question}" if web else question
    system = load_prompt(GENERAL) + style_instructions(style)
    return [ChatMessage("system", system), *_history(history), ChatMessage("user", user)]


def needs_web_messages(question: str) -> list[ChatMessage]:
    return [
        ChatMessage("system", load_prompt(NEEDS_WEB)),
        ChatMessage("user", f"Question: {_neutralise(question[:600])}"),
    ]


def condense_messages(question: str, history: list[HistoryMessage]) -> list[ChatMessage]:
    lines = [
        f"{m.role.capitalize()}: {_MARKER.sub('', m.content).strip()[:600]}"
        for m in history[-HISTORY_MESSAGES:]
    ]
    conversation = "\n".join(lines)
    return [
        ChatMessage("system", load_prompt(CONDENSE)),
        ChatMessage("user", f"Conversation:\n{conversation}\n\nFollow-up question: {question}"),
    ]


def suggest_messages(title: str, excerpt: str) -> list[ChatMessage]:
    return [
        ChatMessage("system", load_prompt(SUGGEST)),
        ChatMessage("user", f'Document: "{title}"\n\n<excerpt>\n{_neutralise(excerpt)}\n</excerpt>'),
    ]


def summary_messages(title: str, excerpt: str) -> list[ChatMessage]:
    return [
        ChatMessage("system", load_prompt(SUMMARY)),
        ChatMessage("user", f'Document: "{title}"\n\n<excerpt>\n{_neutralise(excerpt)}\n</excerpt>'),
    ]


def clean_summary(text: str) -> str:
    return tidy_dashes(" ".join(text.split()))[:600]


def followup_messages(question: str, answer: str) -> list[ChatMessage]:
    clean = _MARKER.sub("", answer).strip()[:2000]
    return [
        ChatMessage("system", load_prompt(FOLLOWUP)),
        ChatMessage(
            "user",
            f"<question>\n{_neutralise(question[:600])}\n</question>\n\n<answer>\n{_neutralise(clean)}\n</answer>",
        ),
    ]


def parse_questions(text: str, *, limit: int = 3) -> list[str]:
    questions = []
    for line in text.splitlines():
        line = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", line).strip().strip('"')
        if line and len(line) <= 200:
            questions.append(line if line.endswith("?") else f"{line}?")
    return questions[:limit]


# Some models (gpt-oss) write citations as 【1】 or 【1†L3-L5】, or with full-width brackets
# and commas (U+3010/U+3011, U+FF3B/U+FF3D, U+FF0C).
_ALT_MARKER = re.compile(
    "[\u3010\uff3b]\\s*(\\d{1,3}(?:\\s*[,\uff0c]\\s*\\d{1,3})*)\\s*(?:\u2020[^\u3011\uff3d]*)?[\u3011\uff3d]"
)
_LIST_SEPARATOR = re.compile("\\s*[,\uff0c]\\s*")


def normalize_markers(answer: str) -> str:
    """Rewrite alternative citation markers as [n]."""
    return _ALT_MARKER.sub(lambda m: "[" + _LIST_SEPARATOR.sub(", ", m.group(1)) + "]", answer)


# Em/en dashes (U+2014/U+2013) used to join clauses, as in "two seasons, then the first aired".
# Ranges between numbers ("2017-2021" or "pp. 3-4" written with an en dash) are left alone.
_CLAUSE_DASH = re.compile(r"(?<=[^\W\d_])\s*[\u2014\u2013]\s*(?=[^\W\d_])|\s+[\u2014\u2013]\s+")


def tidy_dashes(answer: str) -> str:
    """Replace dashes that join clauses with commas (the prompt asks for none; models still slip)."""
    return _CLAUSE_DASH.sub(", ", answer)


def cited_markers(answer: str) -> list[int]:
    """Citation numbers in order of first appearance: "[2] ... [1, 2]" -> [2, 1]."""
    seen: list[int] = []
    for match in _MARKER.finditer(answer):
        for part in match.group(1).split(","):
            number = int(part)
            if number not in seen:
                seen.append(number)
    return seen


def snippet(content: str, limit: int = QUOTE_CHARS) -> str:
    text = " ".join(content.split())
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0]
    return cut + "…"


def citation_payload(item: ContextItem) -> dict[str, Any]:
    return {
        "marker": item.marker,
        "chunk_id": str(item.chunk_id),
        "source_id": str(item.source_id),
        "source_title": item.source_title,
        "source_type": item.source_type.value,
        "locator": item.citation_locator,
        "quote": snippet(item.citation_content),
    }


def resolve_citations(answer: str, items: list[ContextItem]) -> list[dict[str, Any]]:
    """Citations for the markers the answer actually used (unknown numbers are dropped)."""
    by_marker = {item.marker: item for item in items}
    return [citation_payload(by_marker[n]) for n in cited_markers(answer) if n in by_marker]


# ---------------------------------------------------------------------------- precise citations

_SENTENCE = re.compile(r"[^.!?\n]+(?:[.!?]+|$)")
_TERM = re.compile(r"[a-z0-9]+")
_COMMON = frozenset(
    [
        "the",
        "and",
        "for",
        "are",
        "was",
        "were",
        "with",
        "that",
        "this",
        "from",
        "have",
        "has",
        "had",
        "not",
        "but",
        "its",
        "they",
        "their",
        "there",
        "what",
        "which",
        "when",
        "where",
        "who",
        "how",
        "why",
        "can",
        "will",
        "would",
        "should",
        "could",
        "into",
        "about",
        "than",
        "then",
        "them",
        "these",
        "those",
        "also",
        "such",
        "your",
        "you",
        "our",
        "more",
        "most",
        "some",
        "any",
        "all",
        "each",
        "other",
        "only",
        "very",
    ]
)


def _terms(text: str) -> set[str]:
    return {t for t in _TERM.findall(text.lower()) if len(t) > 2 and t not in _COMMON}


def _sentences(text: str) -> list[tuple[int, int]]:
    return [(m.start(), m.end()) for m in _SENTENCE.finditer(text) if m.group().strip()]


_LEADING_MARKERS = re.compile(r"^\s*(?:\[\d{1,3}(?:\s*,\s*\d{1,3})*\]\s*)+")


def _numbers(text: str) -> set[int]:
    return {int(n) for m in _MARKER.finditer(text) for n in m.group(1).split(",")}


def _claims_citing(answer: str, marker: int) -> str:
    """The answer sentences that cite `marker`, without their markers. Markers placed after the
    full stop ("... here. [1] Next ...") belong to the sentence before them."""
    claims: list[str] = []
    previous = ""
    for start, end in _sentences(answer):
        sentence = answer[start:end]
        leading = _LEADING_MARKERS.match(sentence)
        if leading:
            if marker in _numbers(leading.group()) and previous and previous not in claims:
                claims.append(previous)
            sentence = sentence[leading.end() :]
        text = _MARKER.sub("", sentence).strip()
        if text and marker in _numbers(sentence):
            claims.append(text)
        if text:
            previous = text
    if not claims:  # e.g. a marker after a list item
        claims = [_MARKER.sub("", line) for line in answer.splitlines() if f"[{marker}" in line]
    return " ".join(claims)


def _page_of(offset: int, starts: list[int]) -> int:
    return max(1, bisect_right(starts, offset))


def refine_citation(answer: str, item: ContextItem, page_starts: list[int] | None) -> dict[str, Any]:
    """Point a citation at the sentence of the cited passage that best supports the claim.

    The quote becomes that sentence, and for paged sources the page becomes the page that
    sentence is on (a passage can span pages). Falls back to the passage itself.
    """
    payload = citation_payload(item)
    claim_terms = _terms(_claims_citing(answer, item.marker))
    base = item.locator.get("char_start")
    if not claim_terms or not isinstance(base, int):
        return payload
    sentences = [(start, end, _terms(item.content[start:end])) for start, end in _sentences(item.content)]
    # Words that appear in many sentences of the passage ("page", the document's name) say
    # little about which sentence is meant; rare words and words with digits (ids, numbers) say
    # a lot. Weight each shared word accordingly.
    frequency: dict[str, int] = {}
    for _, _, terms in sentences:
        for term in terms:
            frequency[term] = frequency.get(term, 0) + 1

    def weight(term: str) -> float:
        return (2.0 if any(ch.isdigit() for ch in term) else 1.0) / frequency[term]

    best: tuple[float, int, int] = (0.0, 0, 0)
    for start, end, terms in sentences:
        shared = claim_terms & terms
        if not shared:
            continue
        score = sum(weight(t) for t in shared) / len(terms) ** 0.5
        if score > best[0]:
            best = (score, start, end)
    if best[0] == 0.0:
        return payload
    _, start, end = best
    locator = dict(item.locator)
    if page_starts and "page" in locator:
        page = _page_of(base + start, page_starts)
        page_end = _page_of(base + end - 1, page_starts)
        locator["page"] = page
        if page_end != page:
            locator["page_end"] = page_end
        else:
            locator.pop("page_end", None)
    payload["locator"] = locator
    payload["quote"] = snippet(item.content[start:end].strip())
    return payload


def resolve_precise_citations(
    answer: str, items: list[ContextItem], page_starts: dict[uuid.UUID, list[int]]
) -> list[dict[str, Any]]:
    """Like `resolve_citations`, with each citation narrowed to its best-matching sentence."""
    by_marker = {item.marker: item for item in items}
    return [
        refine_citation(answer, by_marker[n], page_starts.get(by_marker[n].source_id))
        for n in cited_markers(answer)
        if n in by_marker
    ]


# ---------------------------------------------------------------------------- web citations


def web_citation_payload(item: WebItem, answer: str | None = None) -> dict[str, Any]:
    """A citation to a web page: no source document, a URL instead. The quote is the sentence
    of the page that best matches the claims citing it (or the start of the page)."""
    content = item.result.content
    quote = snippet(content)
    claim_terms = _terms(_claims_citing(answer, item.marker)) if answer else set()
    if claim_terms:
        best = max(
            ((len(claim_terms & _terms(content[s:e])), s, e) for s, e in _sentences(content)),
            default=(0, 0, 0),
        )
        if best[0]:
            quote = snippet(content[best[1] : best[2]].strip())
    return {
        "marker": item.marker,
        "chunk_id": None,
        "source_id": None,
        "source_title": item.result.title,
        "source_type": "web",
        "locator": {"url": item.result.url},
        "quote": quote,
        "url": item.result.url,
    }


def resolve_all_citations(
    answer: str, items: list[ContextItem], web: list[WebItem], page_starts: dict[uuid.UUID, list[int]]
) -> list[dict[str, Any]]:
    """Workspace and web citations, in the order the answer first uses them."""
    by_marker = {item.marker: item for item in items}
    web_by_marker = {w.marker: w for w in web}
    citations = []
    for n in cited_markers(answer):
        if n in by_marker:
            item = by_marker[n]
            citations.append(refine_citation(answer, item, page_starts.get(item.source_id)))
        elif n in web_by_marker:
            citations.append(web_citation_payload(web_by_marker[n], answer))
    return citations
