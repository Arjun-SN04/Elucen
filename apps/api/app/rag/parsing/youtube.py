"""YouTube ingestion: transcript segments with timestamps, title from oEmbed."""

import asyncio
import re
from urllib.parse import parse_qs, urlsplit

import httpx
from youtube_transcript_api import (
    CouldNotRetrieveTranscript,
    NoTranscriptFound,
    RequestBlocked,
    TranscriptsDisabled,
    VideoUnavailable,
    YouTubeTranscriptApi,
)
from youtube_transcript_api.proxies import GenericProxyConfig

from app.rag.types import ParsedDocument, ParseError, Segment

_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}
_PREFERRED_LANGUAGES = ["en", "en-US", "en-GB"]


def youtube_video_id(url: str) -> str | None:
    """The 11-character video id from any common YouTube link form, or None."""
    parts = urlsplit(url.strip())
    host = (parts.hostname or "").lower()
    if host not in _HOSTS:
        return None
    candidate: str | None = None
    if host == "youtu.be":
        candidate = parts.path.lstrip("/").split("/")[0]
    elif parts.path == "/watch":
        values = parse_qs(parts.query).get("v")
        candidate = values[0] if values else None
    else:
        pieces = [p for p in parts.path.split("/") if p]
        if len(pieces) >= 2 and pieces[0] in {"embed", "shorts", "live", "v"}:
            candidate = pieces[1]
    return candidate if candidate and _ID.match(candidate) else None


def is_youtube_url(url: str) -> bool:
    return youtube_video_id(url) is not None


def _fetch_transcript(video_id: str, proxy_url: str | None = None) -> tuple[list[Segment], str]:
    proxy = GenericProxyConfig(http_url=proxy_url, https_url=proxy_url) if proxy_url else None
    api = YouTubeTranscriptApi(proxy_config=proxy)
    try:
        transcripts = api.list(video_id)
        try:
            transcript = transcripts.find_transcript(_PREFERRED_LANGUAGES)
        except NoTranscriptFound:
            transcript = next(iter(transcripts))
        fetched = transcript.fetch()
    except (TranscriptsDisabled, NoTranscriptFound, StopIteration) as exc:
        raise ParseError("This video has no transcript or captions, so it can't be imported.") from exc
    except VideoUnavailable as exc:
        raise ParseError("This video is unavailable or private.") from exc
    except RequestBlocked as exc:  # includes IpBlocked
        raise ParseError(
            "YouTube is blocking transcript requests from this server. Try again later; "
            "an administrator can route them through a proxy (YOUTUBE_PROXY_URL)."
        ) from exc
    except CouldNotRetrieveTranscript as exc:
        raise ParseError("YouTube didn't return a transcript for this video. Try again later.") from exc

    segments: list[Segment] = []
    for snippet in fetched:
        text = " ".join(snippet.text.split())
        if not text:
            continue
        start = round(snippet.start * 1000)
        segments.append(Segment(text=text, start_ms=start, end_ms=start + round(snippet.duration * 1000)))
    return segments, transcript.language_code


async def _title(url: str) -> str | None:
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                "https://www.youtube.com/oembed", params={"url": url, "format": "json"}
            )
        if response.status_code == 200:
            title = response.json().get("title")
            return str(title) if title else None
    except (httpx.HTTPError, ValueError):
        return None
    return None


async def parse_youtube(url: str, *, proxy_url: str | None = None) -> ParsedDocument:
    video_id = youtube_video_id(url)
    if video_id is None:
        raise ParseError("That isn't a YouTube video link.")
    (segments, language), title = await asyncio.gather(
        asyncio.to_thread(_fetch_transcript, video_id, proxy_url), _title(url)
    )
    if not segments:
        raise ParseError("This video's transcript is empty.")
    duration = max(s.end_ms or 0 for s in segments)
    return ParsedDocument(
        segments=segments,
        title=title,
        duration_ms=duration,
        metadata={"video_id": video_id, "language": language},
    )
