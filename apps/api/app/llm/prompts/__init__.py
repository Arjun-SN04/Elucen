"""Versioned prompt files. Changing a prompt means adding a new `_vN` file and pointing to it."""

from functools import cache
from pathlib import Path

_DIR = Path(__file__).parent

ANSWER = "answer_v3"
ANSWER_WEB = "answer_web_v1"
CONDENSE = "condense_v1"
FOLLOWUP = "followup_v2"
GENERAL = "general_v2"
NEEDS_WEB = "needs_web_v1"
SUGGEST = "suggest_v1"
SUMMARY = "summary_v1"
PAGE_WRITE = "page_write_v1"
PAGE_DRAFT = "page_draft_v1"
PAGE_ASK = "page_ask_v1"


@cache
def load_prompt(name: str) -> str:
    return (_DIR / f"{name}.md").read_text(encoding="utf-8").strip()
