"""Optional live web search for answers (Tavily, or Groq's built-in browser search).

Results become numbered context items next to the workspace's own passages, and the model
cites them the same way.

Web text is as untrusted as document text: it goes through the same <source> wrapping.
"""

import re
from dataclasses import dataclass
from typing import Protocol
from urllib.parse import urlparse

import httpx
import structlog

log = structlog.get_logger(__name__)

TAVILY_URL = "https://api.tavily.com/search"
CONTENT_CHARS = 1500


@dataclass(frozen=True)
class WebResult:
    title: str
    url: str
    content: str

    @property
    def domain(self) -> str:
        host = urlparse(self.url).hostname or self.url
        return host.removeprefix("www.")


class WebSearch(Protocol):
    async def search(self, query: str, *, max_results: int) -> list[WebResult]: ...


def _clean(results: list[WebResult]) -> list[WebResult]:
    seen: set[str] = set()
    cleaned = []
    for r in results:
        if not r.url.startswith(("http://", "https://")) or r.url in seen or not r.content.strip():
            continue
        seen.add(r.url)
        cleaned.append(
            WebResult(
                title=r.title.strip()[:200] or r.url, url=r.url, content=r.content.strip()[:CONTENT_CHARS]
            )
        )
    return cleaned


class TavilySearch:
    """Tavily's search API. Failures return no results: the answer still uses the sources."""

    def __init__(self, api_key: str, *, timeout: float = 12.0) -> None:
        self._api_key = api_key
        self._timeout = timeout

    async def search(self, query: str, *, max_results: int) -> list[WebResult]:
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                resp = await client.post(
                    TAVILY_URL,
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    json={
                        "query": query[:400],
                        "max_results": max_results,
                        "search_depth": "basic",
                        "include_answer": False,
                        "include_raw_content": False,
                    },
                )
                resp.raise_for_status()
                data = resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            log.warning("web_search_failed", error=type(exc).__name__)
            return []
        return _clean(
            [
                WebResult(
                    title=str(r.get("title") or ""),
                    url=str(r.get("url") or ""),
                    content=str(r.get("content") or ""),
                )
                for r in data.get("results", [])
                if isinstance(r, dict)
            ]
        )[:max_results]


GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
_LINE_PREFIX = re.compile(r"^L\d+: ?", re.MULTILINE)
_CURSOR_REF = re.compile("\u3010[^\u3011]*\u3011")


def _page_text(text: str) -> str:
    """Browser output is numbered lines ("L12: ...") with cursor references; keep the prose."""
    lines = [line for line in _LINE_PREFIX.sub("", text).splitlines() if not line.startswith("URL: ")]
    return _CURSOR_REF.sub("", " ".join(" ".join(lines).split()))


class GroqBrowserSearch:
    """Groq's built-in `browser_search` tool on gpt-oss models (uses the existing Groq key).

    The model searches and opens the most relevant pages; the opened pages' text becomes the
    results. Search hits that weren't opened are kept only if they carry a snippet.
    """

    def __init__(self, api_key: str, model: str = "openai/gpt-oss-20b", *, timeout: float = 30.0) -> None:
        self._api_key = api_key
        self._model = model.removeprefix("groq/")
        self._timeout = timeout

    async def search(self, query: str, *, max_results: int) -> list[WebResult]:
        prompt = (
            f"Search the web for: {query[:400]}\n"
            f"Open the {min(max_results, 3)} most relevant results and read them. "
            "Then reply with one short line."
        )
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                resp = await client.post(
                    GROQ_URL,
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    json={
                        "model": self._model,
                        "messages": [{"role": "user", "content": prompt}],
                        "tools": [{"type": "browser_search"}],
                        "tool_choice": "required",
                        "reasoning_effort": "low",
                        "max_completion_tokens": 400,
                    },
                )
                resp.raise_for_status()
                data = resp.json()
            tools = data["choices"][0]["message"].get("executed_tools") or []
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as exc:
            log.warning("web_search_failed", provider="groq", error=type(exc).__name__)
            return []
        opened: dict[str, WebResult] = {}
        listed: list[WebResult] = []
        for tool in tools:
            results = (tool.get("search_results") or {}).get("results") or []
            for r in results:
                if not isinstance(r, dict):
                    continue
                url, title, content = (
                    str(r.get("url") or ""),
                    str(r.get("title") or ""),
                    str(r.get("content") or ""),
                )
                if tool.get("type") == "browser.open":
                    text = _page_text(content or str(tool.get("output") or ""))
                    if url and text:
                        # The opened page's title is "host - viewing lines ..."; prefer the search title.
                        opened[url] = WebResult(title=title, url=url, content=text)
                else:
                    listed.append(WebResult(title=title, url=url, content=_page_text(content)))
        titles = {r.url: r.title for r in listed}
        pages = [
            WebResult(title=titles.get(r.url, r.title), url=r.url, content=r.content) for r in opened.values()
        ]
        return _clean(pages + [r for r in listed if r.url not in opened])[:max_results]


class FakeWebSearch:
    """Deterministic results for tests and `LLM_FAKE=true`."""

    async def search(self, query: str, *, max_results: int) -> list[WebResult]:
        topic = " ".join(query.split()[:8]).rstrip("?")
        return [
            WebResult(
                title=f"Web result about {topic}",
                url="https://example.com/web-result",
                content=f"A web page discussing {topic}. Webonly007 is a fact found only on the web.",
            )
        ][:max_results]
