import pytest

from app.db.url import DatabaseUrlError, asyncpg_target
from app.worker.celery_app import broker_options


def test_neon_url_is_translated_for_asyncpg() -> None:
    raw = "postgresql://user:pw@ep-cool-name-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    target = asyncpg_target(raw)
    assert target.url == "postgresql+asyncpg://user:pw@ep-cool-name-123456.eu-central-1.aws.neon.tech/neondb"
    assert target.connect_args == {"ssl": "require"}
    assert not target.pooled


def test_neon_pooler_keeps_the_statement_cache() -> None:
    # Neon's PgBouncer supports prepared statements; the cache saves two round trips per query.
    target = asyncpg_target("postgres://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/db?sslmode=verify-full")
    assert not target.pooled
    assert "statement_cache_size" not in target.connect_args


def test_pooler_hosts_disable_prepared_statement_caching() -> None:
    target = asyncpg_target("postgres://u:p@db.example.com/db?sslmode=verify-full", pooled=True)
    assert target.pooled
    assert target.url.endswith("/db?prepared_statement_cache_size=0")
    assert target.connect_args["ssl"] == "verify-full"
    assert target.connect_args["statement_cache_size"] == 0
    name = target.connect_args["prepared_statement_name_func"]
    assert name() != name()  # unique per statement

    supabase = asyncpg_target("postgresql://u:p@aws-0-eu-central-1.pooler.supabase.com:6543/postgres")
    assert supabase.pooled
    assert not asyncpg_target("postgresql://u:p@db.example.com/x", pooled=False).pooled
    assert asyncpg_target("postgresql://u:p@db.example.com/x", pooled=True).pooled


def test_local_urls_are_unchanged() -> None:
    target = asyncpg_target("postgresql+asyncpg://elucen:elucen@localhost:5434/elucen")
    assert target.url == "postgresql+asyncpg://elucen:elucen@localhost:5434/elucen"
    assert target.connect_args == {}


def test_bad_urls_are_rejected() -> None:
    with pytest.raises(DatabaseUrlError):
        asyncpg_target("mysql://u:p@h/db")
    with pytest.raises(DatabaseUrlError):
        asyncpg_target("postgresql://u:p@h/db?sslmode=sometimes")


def test_tls_redis_verifies_certificates() -> None:
    import ssl

    assert broker_options("rediss://default:pw@eu1-x.upstash.io:6379")["broker_use_ssl"] == {
        "ssl_cert_reqs": ssl.CERT_REQUIRED
    }
    assert "broker_use_ssl" not in broker_options("redis://localhost:6379/0")
    assert "broker_use_ssl" not in broker_options("rediss://h:6379/0?ssl_cert_reqs=none")
