"""Turn a Postgres connection string from a cloud provider into what asyncpg needs.

Providers hand out libpq-style URLs (`postgresql://...?sslmode=require&channel_binding=require`).
asyncpg spells TLS differently (`ssl=`) and rejects libpq-only parameters, so they are
translated here. One `DATABASE_URL` then works for the API, the worker, Alembic and (after
`nodePostgresUrl` in apps/web) Better Auth.

Connection poolers in transaction mode (PgBouncer: Neon's `-pooler` hosts, Supabase's port
6543) can't keep prepared statements between transactions, so statement caching is turned off
and each prepared statement gets a unique name.
"""

import uuid
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

_SCHEMES = {"postgres", "postgresql", "postgresql+asyncpg"}
# libpq sslmode -> asyncpg ssl mode (same names; asyncpg accepts these strings).
_SSL_MODES = {"disable", "allow", "prefer", "require", "verify-ca", "verify-full"}
# libpq parameters asyncpg doesn't accept.
_DROP = {
    "sslmode",
    "ssl",
    "channel_binding",
    "sslrootcert",
    "sslcert",
    "sslkey",
    "gssencmode",
    "target_session_attrs",
}


class DatabaseUrlError(ValueError):
    pass


@dataclass(frozen=True)
class AsyncpgTarget:
    url: str
    connect_args: dict[str, Any] = field(default_factory=dict)
    pooled: bool = False


def _unique_statement_name() -> str:
    return f"__asyncpg_{uuid.uuid4().hex}__"


def is_pooler_host(host: str, port: int | None) -> bool:
    host = host.lower()
    return "-pooler." in host or host.endswith(".pooler.supabase.com") or port == 6543


def asyncpg_target(raw: str, *, pooled: bool | None = None) -> AsyncpgTarget:
    """Normalise `raw` for SQLAlchemy + asyncpg. `pooled=None` detects known pooler hosts."""
    parts = urlsplit(raw.strip())
    if parts.scheme not in _SCHEMES:
        raise DatabaseUrlError("DATABASE_URL must start with postgresql:// (or postgres://).")
    query = dict(parse_qsl(parts.query, keep_blank_values=True))

    connect_args: dict[str, Any] = {}
    mode = query.get("sslmode") or query.get("ssl")
    if mode:
        mode = {"true": "require", "1": "require", "false": "disable", "0": "disable"}.get(
            mode.lower(), mode.lower()
        )
        if mode not in _SSL_MODES:
            raise DatabaseUrlError(f"Unsupported sslmode {mode!r} in DATABASE_URL.")
        connect_args["ssl"] = mode
    kept = {k: v for k, v in query.items() if k not in _DROP}

    is_pooled = pooled if pooled is not None else is_pooler_host(parts.hostname or "", parts.port)
    if is_pooled:
        kept["prepared_statement_cache_size"] = "0"
        connect_args["statement_cache_size"] = 0
        connect_args["prepared_statement_name_func"] = _unique_statement_name

    url = urlunsplit(("postgresql+asyncpg", parts.netloc, parts.path, urlencode(kept), parts.fragment))
    return AsyncpgTarget(url=url, connect_args=connect_args, pooled=is_pooled)
