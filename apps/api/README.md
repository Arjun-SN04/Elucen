# Elucen API

FastAPI service that owns all domain data and authorization. Python 3.12, managed with [uv](https://docs.astral.sh/uv/).

## Run

```bash
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000     # interactive docs at http://localhost:8000/docs
uv run celery -A app.worker.celery_app worker --loglevel=INFO   # processes uploaded sources
```

The worker needs Redis and object storage (MinIO locally: `make infra`). With `LLM_FAKE=true`, both run without AI provider keys.

Configuration is read from environment variables and the repo-root `.env` (see `app/core/config.py` and `/.env.example`).

## Layout

| Path | What |
| --- | --- |
| `app/main.py` | App factory: CORS, request-id logging, error handlers, routers under `/v1` |
| `app/core/` | Config, JWT/JWKS verification (`security.py`), dependencies (`deps.py`), errors, logging, email, job queue, progress events (Redis pub/sub), rate limiting |
| `app/db/` | SQLAlchemy base (UUIDv7 primary keys, timestamps), session, models |
| `app/schemas/` | Pydantic request and response models |
| `app/routers/` | Thin HTTP layer: validation, auth, calling services, commit |
| `app/services/` | Business logic (no FastAPI imports): workspaces, members, invitations, sources, ingestion pipeline, chat |
| `app/rag/` | Parsing (PDF, DOCX, text, web, YouTube), chunking, embedding, hybrid retrieval, reranking, prompt and citation handling. See [docs/RAG.md](../../docs/RAG.md) |
| `app/llm/` | LiteLLM chat client with fallbacks, model registry, versioned prompts (`prompts/*.md`), fakes |
| `app/storage/` | S3-compatible storage (MinIO / R2) and presigned URLs |
| `app/worker/` | Celery app and the `ingest_source` task |
| `migrations/` | Alembic (async). Better Auth's tables are ignored. |
| `scripts/export_openapi.py` | Writes the OpenAPI schema used to generate `packages/api-client` |

**Tenant isolation:** every workspace-scoped route depends on `require_role(Role.X)` in `app/core/deps.py`. It resolves the caller's membership for `{workspace_id}`, returns 404 for non-members and 403 for members whose role is too low.

**Errors** always have the shape `{"error": {"code", "message", "details"}}`.

## Checks

```bash
uv run ruff check . && uv run ruff format --check .
uv run mypy                      # strict on app/
uv run pytest                    # needs Postgres at TEST_DATABASE_URL (created by infra/postgres/init.sql)
```

Each test runs inside a transaction that is rolled back afterwards, so tests don't leak data. JWTs in tests are signed with a throwaway Ed25519 key served from an in-memory JWKS. Storage, the job queue, progress events and AI calls are replaced by in-memory fakes (`tests/conftest.py`); the ingestion tests run the real pipeline on generated PDFs and Word files (`tests/helpers.py`).
