"""Web page ingestion: a guarded fetch, then trafilatura for the main content.

The fetch refuses private, loopback and link-local addresses (including after redirects),
so a user can't make the server read internal services (SSRF).
"""

import asyncio
import ipaddress
import re
import socket
from urllib.parse import urljoin, urlsplit

import httpx
import trafilatura

from app.rag.parsing.text import parse_text
from app.rag.types import ParsedDocument, ParseError

MAX_PAGE_BYTES = 10 * 1024 * 1024
_MAX_REDIRECTS = 5
_TIMEOUT = httpx.Timeout(20.0, connect=10.0)
_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; ElucenBot/1.0)",
    "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
}


def _is_public(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


async def ensure_public_url(url: str) -> None:
    parts = urlsplit(url)
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise ParseError("Only http and https links can be added.")
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(
            parts.hostname, parts.port or (443 if parts.scheme == "https" else 80), type=socket.SOCK_STREAM
        )
    except socket.gaierror as exc:
        raise ParseError("That website couldn't be found. Check the link.") from exc
    for info in infos:
        if not _is_public(ipaddress.ip_address(info[4][0])):
            raise ParseError("Links to private or local network addresses can't be added.")


async def fetch_html(url: str, client: httpx.AsyncClient | None = None) -> tuple[str, str]:
    """Fetch a page, following redirects manually so every hop is checked. Returns (final_url, html)."""
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=_TIMEOUT, headers=_HEADERS, follow_redirects=False)
    try:
        current = url
        for _ in range(_MAX_REDIRECTS + 1):
            await ensure_public_url(current)
            async with client.stream("GET", current) as response:
                if response.is_redirect and "location" in response.headers:
                    current = urljoin(current, response.headers["location"])
                    continue
                if response.status_code >= 400:
                    raise ParseError(f"The page couldn't be loaded (HTTP {response.status_code}).")
                content_type = response.headers.get("content-type", "")
                if "html" not in content_type and "xml" not in content_type:
                    raise ParseError("That link isn't a web page. Upload files directly instead.")
                body = bytearray()
                async for part in response.aiter_bytes():
                    body.extend(part)
                    if len(body) > MAX_PAGE_BYTES:
                        raise ParseError("That page is too large to import.")
                return current, body.decode(response.encoding or "utf-8", errors="replace")
        raise ParseError("That link redirects too many times.")
    except httpx.HTTPError as exc:
        raise ParseError("The page couldn't be loaded. Check the link and try again.") from exc
    finally:
        if own_client:
            await client.aclose()


_FOOTNOTE_REF = re.compile(r"\s?\\?\[(?:\d{1,3}|[a-z]|note \d{1,3}|citation needed)\\?\]", re.IGNORECASE)
_HTML_TAG = re.compile(r"</?(?:sup|sub|span|small|u|mark)[^>]*>", re.IGNORECASE)
_EMPHASIS = re.compile(r"(\*\*|__)(.+?)\1")
_ESCAPE = re.compile(r"\\([\\`*_{}\[\]()#+\-.!|>])")


def clean_markdown(text: str) -> str:
    """Make trafilatura's Markdown read as plain text, keeping headings and lists.

    Footnote references like "[12]" are removed: they would look like citation markers to the
    model and to readers.
    """
    text = _HTML_TAG.sub("", text)
    text = _FOOTNOTE_REF.sub("", text)
    text = _EMPHASIS.sub(r"\2", text)
    return _ESCAPE.sub(r"\1", text)


def parse_html(html: str, url: str) -> ParsedDocument:
    markdown = trafilatura.extract(
        html,
        url=url,
        output_format="markdown",
        include_tables=True,
        include_links=False,
        include_images=False,
        include_comments=False,
        favor_recall=True,
    )
    if not markdown or not markdown.strip():
        raise ParseError("No readable text was found on that page.")
    meta = trafilatura.extract_metadata(html, default_url=url)
    doc = parse_text(clean_markdown(markdown), markdown=True)
    doc.title = (meta.title if meta and meta.title else None) or doc.title
    doc.metadata = {
        "url": url,
        "site_name": meta.sitename if meta else None,
        "author": meta.author if meta else None,
        "published": meta.date if meta else None,
    }
    return doc


async def parse_url(url: str) -> ParsedDocument:
    final_url, html = await fetch_html(url)
    return await asyncio.to_thread(parse_html, html, final_url)
