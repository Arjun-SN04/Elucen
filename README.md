# Elucen

An AI knowledge workspace: bring your sources together and get answers you can verify. Every answer cites the exact page, paragraph or timestamp it came from.

The full product spec is in [docs/SPEC.md](docs/SPEC.md), and technical decisions are in [docs/DECISIONS.md](docs/DECISIONS.md).

**Status: Phase 0 (Foundations).** Auth, workspaces, members, roles and invitations.

## Repository layout

| Path | What |
| --- | --- |
| `apps/web` | Next.js 15 app: UI and Better Auth (sign-in, sessions, JWT issuance) |
| `apps/api` | FastAPI app: domain logic, authorization, JWT verification via JWKS |
| `packages/api-client` | TypeScript client generated from the API's OpenAPI schema |
| `infra/` | Docker Compose (Postgres + pgvector, Redis, MinIO, Mailpit, api, web) and Dockerfiles |
| `docs/` | Spec and decision log |

## Prerequisites

- Docker with Compose v2. Your user must be able to run `docker`; on Linux: `sudo usermod -aG docker $USER`, then log in again.
- Node.js 22+ with pnpm (`corepack enable`)
- [uv](https://docs.astral.sh/uv/), which installs Python 3.12 for you
- GNU Make

## Quick start

```bash
make setup        # creates .env from .env.example (with a random BETTER_AUTH_SECRET) and installs deps
make up           # full stack in Docker: http://localhost:3000 (web), :8000 (API), :8025 (Mailpit inbox)
```

Open http://localhost:3000 and create an account. The verification email arrives in Mailpit at http://localhost:8025. After you verify, you land in your personal workspace. From **Members → Invite people** you can invite someone; their invite email also appears in Mailpit.

To skip the verification email while developing, set `REQUIRE_EMAIL_VERIFICATION=false` in `.env` and restart (`make up`). New accounts are then signed in right away. Both apps refuse this setting in production.

### Running the apps on your machine (faster reloads)

```bash
make infra        # postgres, redis, minio, mailpit in Docker
make migrate      # Alembic + Better Auth tables
make dev          # api on :8000 and web on :3000 with hot reload
make seed         # optional: demo@elucen.local / elucen-demo-password
```

If port 5432 is already in use (for example by a local Postgres), set `POSTGRES_HOST_PORT` in `.env` and update `DATABASE_URL` and `TEST_DATABASE_URL` to match.

## Common commands

Run `make help` for the full list.

| Command | Does |
| --- | --- |
| `make test` | API tests (pytest, real Postgres) and web unit tests (Vitest) |
| `make e2e` | Playwright end-to-end test (needs `make up`) |
| `make lint` / `make typecheck` | ruff + ESLint / mypy (strict) + tsc |
| `make gen-client` | Regenerate `packages/api-client` after changing API endpoints |
| `make migrate` | Apply database migrations |

To add a migration: `cd apps/api && uv run alembic revision --autogenerate -m "..."`.

## Configuration

All configuration comes from environment variables. Every variable is documented in [.env.example](.env.example). Google and GitHub sign-in are optional: each button appears once its client ID and secret are set.

- Google OAuth redirect URI: `http://localhost:3000/api/auth/callback/google`
- GitHub OAuth callback URL: `http://localhost:3000/api/auth/callback/github`

## How authentication works

1. Better Auth (inside Next.js) handles sign-up and sign-in, email verification and OAuth, and keeps a session cookie.
2. The browser exchanges the session for a 15-minute JWT (`/api/auth/token`, signed with Ed25519) and sends it to the API as `Authorization: Bearer …`.
3. The API verifies the JWT against Better Auth's JWKS (`/api/auth/jwks`). Every workspace route then checks membership and role. Non-members get `404`.

## CI

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on every PR:

- API: ruff, mypy, a migration round-trip and pytest
- Web: ESLint, tsc, Vitest and `next build`
- A check that the generated API client is up to date
- Playwright e2e against the Docker Compose stack

On `main`, CI also builds the production Docker images.
