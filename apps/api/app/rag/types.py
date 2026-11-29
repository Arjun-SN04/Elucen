from dataclasses import dataclass, field
from typing import Any


class ParseError(Exception):
    """A source couldn't be read. The message is shown to the user, so keep it friendly."""


@dataclass(frozen=True)
class Segment:
    """A piece of a parsed source, in reading order.

    Headings are their own segments (`is_heading=True`); body segments carry the heading
    path they sit under. Transcript segments carry start/end times instead of pages.
    """

    text: str
    page: int | None = None
    heading_path: tuple[str, ...] = ()
    is_heading: bool = False
    start_ms: int | None = None
    end_ms: int | None = None


@dataclass
class ParsedDocument:
    segments: list[Segment]
    title: str | None = None
    page_count: int | None = None
    duration_ms: int | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def is_transcript(self) -> bool:
        return any(s.start_ms is not None for s in self.segments)
