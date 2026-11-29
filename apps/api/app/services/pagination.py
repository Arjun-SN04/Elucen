import base64
import json
from typing import Any

from app.core.errors import AppError

DEFAULT_LIMIT = 50
MAX_LIMIT = 100


def encode_cursor(values: dict[str, Any]) -> str:
    raw = json.dumps(values, separators=(",", ":"), default=str).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_cursor(cursor: str | None) -> dict[str, Any] | None:
    if not cursor:
        return None
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode()))
    except (ValueError, json.JSONDecodeError) as exc:
        raise AppError("Invalid cursor.", code="invalid_cursor") from exc
    if not isinstance(data, dict):
        raise AppError("Invalid cursor.", code="invalid_cursor")
    return data
