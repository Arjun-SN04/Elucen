# Elucen

**An AI knowledge workspace: bring your documents, web pages, videos and notes together, ask questions, and get answers that cite the exact page, paragraph or timestamp they came from.**

![Next.js](https://img.shields.io/badge/Next.js_15-000000?logo=nextdotjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white) ![Python](https://img.shields.io/badge/Python_3.12-3776AB?logo=python&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/Postgres_+_pgvector-4169E1?logo=postgresql&logoColor=white) ![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white) ![Celery](https://img.shields.io/badge/Celery-37814A?logo=celery&logoColor=white) ![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C) ![Yjs](https://img.shields.io/badge/Yjs_+_Hocuspocus-F7DF1E) ![Stripe](https://img.shields.io/badge/Stripe-635BFF?logo=stripe&logoColor=white) ![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)

Think **NotebookLM meets Notion**: a shared workspace where you collect sources, write pages, build databases and work with AI, and every answer can be checked against its source in one click. Around 65K lines of TypeScript and Python across a Next.js app, a FastAPI API with Celery workers, and a real-time collaboration server.

---

## Highlights

- **Answers you can verify.** Chat answers stream in with `[n]` citations. Hover to preview; click to open the source at that page (with the line highlighted) or that moment in the video.
- **RAG pipeline written from scratch** (no LangChain): structure-aware chunking, **hybrid search** (pgvector HNSW + Postgres full-text) merged with Reciprocal Rank Fusion, optional reranking, token-budgeted context and prompt-injection-safe source delimiting.
- **Almost any source.** PDF (including scanned), DOCX, PowerPoint, Excel, CSV, EPUB, Markdown, web pages, YouTube, audio and video, plus Google Drive import, with live processing progress.
- **Pages with a block editor** (Tiptap), AI writing inside pages, and **live multiplayer editing** with cursors (Yjs + Hocuspocus), comments with @mentions, notifications and version history with diffs.
- **Databases** whose rows are pages: typed properties, table / board / calendar views, filters and sorts, **AI columns** that fill themselves, and "ask your database" in plain words.
- **AI extras.** A **research agent** (LangGraph) that plans, searches your sources and the web, drafts, checks itself and saves a cited report; two-host **audio overviews** with a synced transcript; **flashcards and quizzes** that cite their sources.
- **Ready for real users.** Stripe billing (Free, Pro, Team), workspace API keys and a public API, Langfuse tracing of every AI call, Sentry error reporting, Ragas answer-quality evals, admin analytics and nightly backups.
- **Secure by design.** Better Auth sessions exchanged for short-lived Ed25519-signed JWTs, role checks on every workspace route, tenant isolation, SSRF protection on link fetching and file-type checks by magic bytes.

## How the RAG pipeline works

```
upload ─► ingest (Celery worker)                                 question
            fetch ─► validate ─► parse ─► chunk ─► embed ─► store       │
                                                                 condense follow-up
                                                                        │
            Postgres: chunks (pgvector HNSW + tsvector GIN) ◄── hybrid search ──► RRF ──► rerank
                                                                        │
                                                     best chunks within a token budget
                                                                        │
                                                 answer (streamed) ──► citations ──► saved
```

Details: [docs/RAG.md](docs/RAG.md).

## Tech stack

| Layer | Technologies |
| --- | --- |
| Frontend | Next.js 15, React, TypeScript, Tailwind CSS, shadcn/ui, Tiptap, Zustand, TanStack Query, react-pdf |
| Collaboration | Yjs, Hocuspocus (live editing server) |
| Auth | Better Auth (email, Google and GitHub sign-in), JWT (Ed25519) |
| Backend | FastAPI, SQLAlchemy (async), Alembic, Celery, Server-Sent Events |
| AI | LiteLLM (Groq for answers, Gemini for embeddings), LangGraph, Cohere Rerank (optional), Tavily web search, edge-tts |
| Data | PostgreSQL + pgvector, Redis, S3-compatible storage (MinIO / Cloudflare R2) |
| Parsing | PyMuPDF, python-docx, python-pptx, openpyxl, trafilatura, youtube-transcript-api, Docling (optional) |
| Ops | Docker Compose, Caddy, GitHub Actions, Stripe, Langfuse, Sentry, Ragas |
| Testing | pytest, Vitest, Playwright, ruff, mypy (strict) |

## Roadmap status

The full product spec is in [docs/SPEC.md](docs/SPEC.md) and technical decisions are in [docs/DECISIONS.md](docs/DECISIONS.md).

**Status: Phase 5 (AI extras).**

- **Phase 0:** accounts, workspaces, members, roles and invitations.
- **Phase 1:** sources (PDF, DOCX, TXT, Markdown, web pages, YouTube) with live processing progress; chat with streamed answers that cite the exact page or timestamp; a source viewer that opens at the citation.
- **Phase 2:** pages with a block editor, AI inside pages, Ctrl/Cmd+K search, and more source types (audio and video, scanned PDFs, PowerPoint, Excel, CSV, EPUB).
- **Phase 3:** several people editing one page live (cursors and avatars), comments with @mentions and in-app notifications, version history with a diff view and a snapshot before every AI edit, page sharing (only me, workspace, or a public read-only link), Google Drive import, and optional Docling for complex PDFs.
- **Phase 4:** databases whose rows are pages, with typed properties; table, board and calendar views; filters and sorts; AI columns that fill themselves with live progress; "Ask your database" in plain words; and templates or a database designed from a description.
- **Phase 5:** a research agent that plans, searches your sources and the web, drafts, checks its draft and saves a cited report page, with a live step timeline; two-host audio overviews with a synced transcript; flashcards and quizzes that cite their sources, with practice scores.
- **Phase 6:** Stripe billing with Free, Pro and Team limits; workspace API keys and a public API to add sources and ask questions; Langfuse tracing of every AI call and Sentry error reporting; Ragas answer-quality evals with run comparison; admin analytics; nightly database backups ([deploy guide](docs/DEPLOY.md), [public API](docs/PUBLIC_API.md)).

## Repository layout

| Path | What |
| --- | --- |
| `apps/web` | Next.js 15 app: UI and Better Auth (sign-in, sessions, JWT issuance) |
| `apps/api` | FastAPI app and Celery worker: domain logic, authorization, ingestion, retrieval, answers |
| `apps/collab` | Live-editing server (Hocuspocus, Yjs). Checks access and saves pages through the API |
| `packages/api-client` | TypeScript client generated from the API's OpenAPI schema |
| `packages/editor-schema` | The page document schema, shared by the editor and the collab server |
| `infra/` | Docker Compose for development (Postgres + pgvector, Redis, MinIO, Mailpit, api, worker, web) and production (Caddy, web, api, worker; data in cloud services), Dockerfiles |
| `docs/` | Spec, decision log, RAG design note, deployment guide |

## Prerequisites

- Docker with Compose v2. Your user must be able to run `docker`; on Linux: `sudo usermod -aG docker $USER`, then log in again.
- Node.js 22+ with pnpm (`corepack enable`)
- [uv](https://docs.astral.sh/uv/), which installs Python 3.12 for you
- GNU Make

## Quick start

```bash
make setup        # creates .env from .env.example (with a random BETTER_AUTH_SECRET) and installs deps
make up           # full stack in Docker: http://localhost:3000 (web), :8000 (API), :8025 (Mailpit inbox)
make seed         # optional: demo@elucen.local / elucen-demo-password, with two sample sources
```

**AI keys.** Answers use Groq and embeddings use Gemini by default; both have free keys:
[console.groq.com/keys](https://console.groq.com/keys) and [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
Put them in `.env` (`GROQ_API_KEY`, `GEMINI_API_KEY`) and run `make up` again. To try the app without keys, set `LLM_FAKE=true`: embeddings and answers then come from deterministic fakes (fine for clicking through, not for real questions). Sources processed in fake mode must be re-added after switching to real keys, because their embeddings differ.

Open http://localhost:3000 and create an account. The verification email arrives in Mailpit at http://localhost:8025. After you verify, you land in your personal workspace.

- **Sources:** drop files or add a link; each shows its progress until it's Ready.
- **Chat:** ask a question. Hover a citation to preview it; click it to open the source at that page or moment.
- **Members → Invite people:** invite someone; their invite email also appears in Mailpit.

**Live editing** needs `COLLAB_SECRET` in `.env` (any random string of 32+ characters: `openssl rand -base64 36`). `make setup` doesn't create it for you. Without it, the collab server won't start and pages save over the API instead (one editor at a time).

To skip the verification email while developing, set `REQUIRE_EMAIL_VERIFICATION=false` in `.env` and restart (`make up`). New accounts are then signed in right away. Both apps refuse this setting in production.

### Running the apps on your machine (faster reloads)

```bash
make infra        # postgres, redis, minio, mailpit in Docker
make migrate      # Alembic + Better Auth tables
make dev          # api on :8000, worker, web on :3000 and collab on :1234, with hot reload
make seed         # optional: demo@elucen.local / elucen-demo-password
```

If port 5432 is already in use (for example by a local Postgres), set `POSTGRES_HOST_PORT` in `.env` and update `DATABASE_URL` and `TEST_DATABASE_URL` to match.

## Common commands

Run `make help` for the full list.

| Command | Does |
| --- | --- |
| `make test` | API tests (pytest, real Postgres) and web unit tests (Vitest) |
| `make e2e` | Playwright end-to-end tests (needs `make up`) |
| `make lint` / `make typecheck` | ruff + ESLint / mypy (strict) + tsc |
| `make gen-client` | Regenerate `packages/api-client` after changing API endpoints |
| `make migrate` | Apply database migrations |

To add a migration: `cd apps/api && uv run alembic revision --autogenerate -m "..."`.

## Configuration

All configuration comes from environment variables. Every variable is documented in [.env.example](.env.example). Google and GitHub sign-in are optional: each button appears once its client ID and secret are set.

- Google OAuth redirect URI: `http://localhost:3000/api/auth/callback/google`
- GitHub OAuth callback URL: `http://localhost:3000/api/auth/callback/github`

## Deploying

[docs/DEPLOY.md](docs/DEPLOY.md) covers production. A small VM (2 GB) runs only the app containers behind Caddy (HTTPS). The data lives in managed cloud services: Neon (Postgres + pgvector), Redis Cloud or Upstash, Cloudflare R2 and Resend.

## How authentication works

1. Better Auth (inside Next.js) handles sign-up and sign-in, email verification and OAuth, and keeps a session cookie.
2. The browser exchanges the session for a 15-minute JWT (`/api/auth/token`, signed with Ed25519) and sends it to the API as `Authorization: Bearer …`.
3. The API verifies the JWT against Better Auth's JWKS (`/api/auth/jwks`). Every workspace route then checks membership and role. Non-members get `404`.

## CI

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on every PR:

- API: ruff, mypy, a migration round-trip and pytest
- Web: ESLint, tsc, Vitest and `next build`
- A check that the generated API client is up to date
- Playwright e2e against the Docker Compose stack, with `LLM_FAKE=true`

On `main`, CI also builds the production Docker images.

## Author

**Arjun S Nair** · [GitHub](https://github.com/Arjun-SN04) · [LinkedIn](https://linkedin.com/in/arjun-s-nair-dev) · [Portfolio](https://arjunsn-portfolio.vercel.app)
