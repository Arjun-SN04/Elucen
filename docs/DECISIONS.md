# Technical decisions

Short records of non-obvious choices: what, why, and what else was considered. Newest phase last.

## Phase 0

### D1. Personal workspace is created by the API on the first `GET /v1/me`
- **What:** `GET /v1/me` creates a personal workspace when the caller has no memberships. It's idempotent, and concurrent calls are made safe by a transaction-scoped advisory lock on the user id.
- **Why:** The spec says Next.js must not touch domain tables, so a Better Auth `user.create` hook can't write `workspaces`. The web app calls `/me` on load anyway.
- **Alternatives:** A Better Auth database hook that calls an internal API endpoint. It needs a service-to-service credential and fails awkwardly when the API is down during sign-up.

### D2. Better Auth tables live in the same database, outside Alembic
- **What:** Better Auth's CLI (`pnpm --filter web auth:migrate`, part of `make migrate`) creates `user`, `session`, `account`, `verification` and `jwks`. Alembic's `include_object` ignores reflected tables it doesn't know, so autogenerate never proposes dropping them.
- **Why:** The spec says Better Auth owns these tables. One database keeps operations simple.
- **Alternatives:** A separate Postgres schema for auth tables. That's cleaner isolation but needs more Better Auth configuration for little gain at this stage.

### D3. `user_profiles` mirror table
- **What:** The API upserts `{id, email, name, image}` from JWT claims into `user_profiles` on `/me`, workspace creation and invitation acceptance. The members list joins it.
- **Why:** Listing members needs other users' names and emails, but the API may only learn about users from JWT claims and may not read Better Auth's tables.
- **Alternatives:** Reading Better Auth's `user` table, which crosses ownership; or denormalizing onto `workspace_members`, which duplicates data per membership.
- **Consequence:** User ids are Better Auth's text ids, so `owner_id`/`user_id` columns are `text` with no foreign key to `user`.

### D4. JWT verification: EdDSA via PyJWT with cached JWKS
- **What:** The Better Auth JWT plugin signs with Ed25519 (EdDSA), its default. Tokens expire after 15 minutes and carry `sub, email, name, image, email_verified, iat, exp, iss, aud`. The API verifies with PyJWT against `AUTH_JWKS_URL`. Keys are cached for 5 minutes, and an unknown `kid` forces a refetch at most every 30 seconds to handle rotation. `iss` and `aud` must both equal `BETTER_AUTH_URL`. Allowed algorithms are EdDSA, RS256, ES256 and PS256; `none` and HS* are rejected.
- **Why:** It's asymmetric (the API never holds a signing secret), and PyJWT is small and well maintained.
- **Alternatives:** `python-jose` (less maintained); `authlib` (heavier).

### D5. Non-members get 404, not 403
- **What:** Every route under `/workspaces/{id}` resolves membership through `require_role(...)`. Non-members get `404 not_found`; members without enough privilege get `403 forbidden`.
- **Why:** This doesn't reveal whether a workspace id exists.

### D6. Role rules
- Owner > admin > editor > viewer.
- Only owners grant the owner role or change or remove owners.
- Admins manage only lower roles, never other admins.
- Anyone can leave a workspace.
- A workspace always keeps at least one owner; the owner rows are locked during the check.
- `workspaces.owner_id` is repointed to another owner when the recorded owner is demoted or leaves.
- Invitations can't grant `owner`.

### D7. Invitations
- **What:** The token is 32 random bytes (urlsafe). Only its SHA-256 is stored. Tokens expire after `INVITATION_TTL_HOURS` (default 7 days) and are single-use. Re-inviting the same email replaces the pending invitation; a partial unique index ensures one pending invitation per email per workspace. Accepting requires the signed-in user's **verified** email to match the invited email. Accepting again as the same user is idempotent.
- **Why:** Hashing means a leaked database dump can't be used to join workspaces. Matching the email prevents forwarded links from being used by someone else.
- **Additions to the spec's endpoint list:** `GET /v1/invitations/{token}` (preview for the accept page), and `GET` / `DELETE /v1/workspaces/{wid}/invitations[/{iid}]` (list and revoke pending invitations).

### D8. Email over SMTP; Mailpit locally
- **What:** Better Auth sends verification emails with nodemailer; the API sends invitation emails with aiosmtplib from a FastAPI background task. Both use the same `SMTP_*` variables. Docker Compose runs Mailpit (inbox at http://localhost:8025), and the Playwright e2e test reads emails through Mailpit's API.
- **Why:** The spec requires email verification and invite emails but names no provider. SMTP works with every provider (Resend, SES, Postmark).
- **New dependencies:** `nodemailer` (web), `aiosmtplib` (api).
- **Later:** Phase 1 adds Celery, so the next email-sending feature should move invitation sends to a worker task with retries.

### D9. UUIDv7 via `uuid-utils`
- Python 3.12's `uuid` module has no `uuid7()`. `uuid-utils` is a small Rust-backed package; values are converted to stdlib `uuid.UUID` for SQLAlchemy.

### D10. A single root `.env`
- **What:** One `.env` at the repo root, documented in `.env.example`. The API loads it through pydantic-settings. The web app loads it through `@next/env` in `next.config.ts` (with `forceReload`, because Next first loads and caches `apps/web`), and in `lib/server-env.ts` for tools such as the Better Auth CLI and the seed script. Docker Compose reads it through `env_file` and overrides the hostnames.
- **Why:** One place to configure the whole monorepo. The Makefile deliberately doesn't `include .env`, because Make would keep quotes (e.g. in `SMTP_FROM`) literally.

### D11. Browser → API auth flow
- **What:** The browser fetches a JWT from `/api/auth/token` (session cookie), caches it in memory until 60 seconds before expiry, and sends it as `Authorization: Bearer`. A 401 drops the cache. Next.js middleware only checks that a session cookie exists; real authorization is the API's job.
- **Why:** Short-lived tokens, no token in `localStorage`, and the API stays stateless.

### D12. Rate limiting in Phase 0
- Better Auth's built-in limiter protects the auth endpoints in production (tighter rules on sign-in, sign-up and verification resend). The Redis-backed per-user API limiter arrives in Phase 1 with the chat endpoints that need it, since Phase 0 has no Redis consumer.

### D13. Celery worker not in Compose yet
- The spec's Compose file lists a `worker` service, but Phase 0 has no background jobs. Per the "no scaffolding ahead" rule, it's added in Phase 1 along with its first task.

### D14. shadcn/ui on the Radix base with the `nova` preset; `field` replaces `form`
- The current shadcn CLI no longer ships the `form` component; forms use `field` together with react-hook-form's `register` / `Controller`. The CLI also generated `import { cn } from "cn"` (an unrelated npm package) under pnpm 12. That was corrected to `@/lib/utils` (clsx + tailwind-merge). Check for this after running `shadcn add`.

### D15. The Better Auth CLI is the `auth` npm package
- `@better-auth/cli` is deprecated. The CLI now ships as `auth`, versioned with `better-auth`.

### D16. MinIO images come from Chainguard
- MinIO no longer publishes `minio/minio` or `minio/mc` on Docker Hub, so Compose uses `chainguard/minio` and `chainguard/minio-client`. These are MinIO built from its own source, so this isn't a switch to different software. The server runs as root because the image's non-root user can't write to a new named volume. That's fine for local development; production storage is decided at deploy time. `minio-init` retries until the server is up, since the image has no tool for a healthcheck.

### D17. `REQUIRE_EMAIL_VERIFICATION` development switch
- Defaults to `true`. With `false`, Better Auth signs users in right after sign-up and sends no verification emails. The API also stops requiring `email_verified` to accept an invitation; the invited email still has to match. Both apps refuse `false` when `ENVIRONMENT=production` (not `NODE_ENV`, which `next build` always sets to production), because then anyone could claim an invitation sent to an address they don't own. API tests always pin it to `true`, so a developer's `.env` can't change their results. The e2e test handles either setting.


## Phase 1: knowledge base and RAG chat

### D18. AI providers: Groq for answers, Gemini for embeddings, all through LiteLLM
- **What:** Defaults are `groq/openai/gpt-oss-120b` for answers, `groq/llama-3.1-8b-instant` for fast tasks (condensing follow-ups, starter questions), `gemini/gemini-3.5-flash-lite` as the fallback, and `gemini/gemini-embedding-2` at 1536 dimensions for embeddings. All are settings; nothing in the code names a model.
- **Why:** The project owner has a Groq key, and Groq has no embedding models. Gemini's embedding model can output exactly 1536 dimensions, so the spec's fixed `vector(1536)` column is unchanged. The free key covers development.
- **Alternatives:** OpenAI `text-embedding-3-small` (the spec's example, paid) needs only an `EMBEDDING_MODEL` change. Local Ollama embeddings (768 or 1024 dimensions) were declined because they'd change the schema. Switching to a model with another dimension needs a migration and a re-embed of every chunk.

### D19. `usage_events` is created in Phase 1
- The spec's data model lists it under Phase 6, but its generation section asks Phase 1 to record a usage event per answer. The table records chat and embedding calls now; Phase 6 adds the remaining kinds and enforces plan limits from it.

### D20. Small additions to the Phase 1 schema and API
- `sources.text` holds the full extracted text (deferred loading), `sources.chunk_count` is denormalised for lists, and `messages.workspace_id` lets every query filter by workspace directly.
- Extra endpoints: `GET /sources/{id}/text` (viewer highlighting), `GET /sources/{id}/file-url` (presigned download for the PDF viewer), `GET /suggested-questions`, and `POST /conversations/{id}/regenerate`.

### D21. Conversations are private to the member who started them
- The spec doesn't say who can see a conversation. A chat is usually exploratory and personal, so other members can't list or open it (404). Sharing answers is a Phase 2 concern, via pages.

### D22. Deleting a source archives it
- The source row gets `archived_at`; its chunks, text and stored file are deleted. Old answers keep their citations (title and quote are stored on the message), and the viewer says the source was deleted.

### D23. Keyword search matches any word of the question
- `websearch_to_tsquery` ANDs plain words, so a full question almost never matches. Joining the words with `or` (quoted phrases stay phrases) lets `ts_rank_cd` rank chunks by how many terms they share. It is still `websearch_to_tsquery`, as the spec asks.

### D24. Citations are narrowed to the supporting sentence
- A chunk often spans two pages, and merged neighbouring chunks span more. After an answer, each citation is narrowed to the sentence of its passage with the best term overlap with the claim citing it. Its page then comes from the page offsets saved at ingestion, and its quote is that sentence. Without that, "open the cited page" would land up to a page early. The highlight in text viewers uses the same sentence.

### D25. `LLM_FAKE`: deterministic AI without keys
- `LLM_FAKE=true` swaps in a feature-hashing embedder and a chat model that answers with the best-matching context sentence (or "couldn't find"). Tests and CI's end-to-end job use it, and so can someone trying the app before getting keys. Both settings validators refuse it in production.

### D26. Streaming: FastAPI's built-in SSE, read with fetch in the browser
- FastAPI 0.165 has `EventSourceResponse` with automatic keep-alives, so no SSE library was added. The browser's `EventSource` can't send an `Authorization` header or a POST body, so `@elucen/api-client` parses the stream from `fetch`.
- The workspace role check ends its read transaction immediately, and the answer stream opens its own short sessions. Otherwise a long answer would keep a connection idle in a transaction.

### D27. Web dependencies: react-markdown + remark-gfm, react-pdf + pdfjs-dist
- Answers are Markdown (lists, emphasis, tables), and citation markers become pills through the link renderer. react-markdown doesn't render raw HTML, which matters for model output. react-pdf is the spec's PDF viewer; `pdfjs-dist` is a direct dependency so its worker file resolves under pnpm.

### D28. URL ingestion guards against SSRF
- The server resolves the hostname and refuses private, loopback, link-local and other non-global addresses, re-checking on every redirect hop. Responses are limited to 10 MB of HTML. There is a residual DNS-rebinding window between the check and the connection. Closing it fully needs an egress proxy, which is out of scope for a single-VM deploy.

### D29. PyMuPDF is AGPL-licensed
- The spec chooses PyMuPDF. It is dual-licensed: AGPL, or commercial from Artifex. Running Elucen as a network service under the AGPL means offering its source to users. That's fine for this project, but a closed-source commercial deployment would need a licence or a different parser.

### D30. Deployment: one origin behind Caddy (see D34 for the data services)
- Caddy routes `/v1/*` to the API and everything else to the web app on one domain, with automatic HTTPS. There is no cross-origin API traffic in production, and SSE is streamed with `flush_interval -1`. The web image fixes `NEXT_PUBLIC_*` values and the CSP (which includes the storage origin) at build time, so they're build arguments. Better Auth's migrations run in a one-shot `web-migrate` service built from the build stage, because the slim runtime image has no CLI.

### D31. Provider errors are caught by their base class
- LiteLLM raises the OpenAI SDK's exception classes (`RateLimitError` doesn't inherit from `litellm.APIError`). Model fallback, reranking and embeddings therefore catch the transient error types explicitly, or any exception where falling back is always safe. Embeddings retry with exponential backoff only on rate limits, timeouts and server errors.

### D32. MinIO CORS and the browser
- Local MinIO allows cross-origin requests by default, so presigned PUT/GET work from `localhost:3000`. R2 needs a bucket CORS policy, documented in `docs/DEPLOY.md`.

## UI refresh

### D33. Animate UI for motion; Lucide icons for workspaces
- **What:** [Animate UI](https://animate-ui.com) (`@animate-ui/react` and `motion`) adds motion to the UI, at the project owner's request.
  - Its CLI (`npx @animate-ui/cli animate all`) switched the Radix imports of the shadcn components (dialog, alert dialog, sheet, dropdown menu, popover, hover card, tooltip, select, tabs, checkbox, progress) to Animate UI's animated primitives, and removed the CSS animation classes Motion replaces. The components' API and styling are unchanged.
  - Effects used: chat messages slide in, the "searching/writing" status shimmers, cards and suggested questions fade in one after another, progress percentages slide, the copy button animates, and the theme switch wipes across the page.
  - Styling stays Tailwind CSS v4.
- **Icons:** workspace icons are now chosen from a set of Lucide icons (stored by name) instead of typed emoji. Older emoji values fall back to the workspace's initial.
- **Licence:** Animate UI is MIT plus a Commons Clause. It is free to use in an app, commercially too, but the components themselves can't be sold or redistributed on their own.
- **Tests:** jsdom has no Web Animations API, so `vitest.setup.ts` stubs `Element.animate` and `getAnimations`.
- **Watch out:** after `shadcn add`, run `npx @animate-ui/cli@latest animate all` again, and check for the `from "cn"` import bug (D14). Animate UI's `Fade`/`Slide` wrap children in a `div`, so links or buttons inside a grid need `block`/`w-full` to keep filling their cell.


### D34. Production data lives in managed cloud services
- **What:** The production Compose file runs only Caddy, web, API and worker, plus two one-shot migration jobs. Postgres (e.g. Neon), Redis (e.g. Redis Cloud or Upstash), files (R2) and email (Resend) are managed services configured in `infra/prod.env`. Local development still runs everything in Docker.
- **Why:** The project owner wants a small VM that doesn't spend memory on databases. Managed services also handle backups and upgrades, and the VM can be replaced without losing data. The defaults (one API process, one worker process, a 384 MB web heap) fit a 2 GB VM.
- **One URL for both apps:**
  - `DATABASE_URL` can be pasted exactly as the provider gives it. The API (`app/db/url.py`) translates `sslmode` to asyncpg's `ssl` and drops libpq-only parameters such as `channel_binding`. The web app (`nodePostgresUrl`) does the reverse for node-postgres.
  - Transaction-mode poolers (Neon `-pooler` hosts, Supabase port 6543, or `DATABASE_POOLED=true`) get asyncpg's statement cache turned off and unique prepared-statement names. This was verified against PgBouncer 1.26 in transaction mode: migrations, Better Auth's migrations and concurrent retrieval queries all worked.
  - Engines recycle connections after 5 minutes, because cloud databases close idle ones.
- **Redis:** `rediss://` URLs make Celery verify the TLS certificate. Connections use keep-alives and health checks. The Celery worker polls Redis continuously (tens of thousands of commands a day even when idle), so Upstash's free daily command allowance isn't enough; the docs recommend Redis Cloud's free tier or a paid Upstash plan.
- **Settings:** empty values in `.env` now mean "use the default" (`env_ignore_empty`), so templates can list optional settings with blank values.
- **Not verified:** real Neon, Redis Cloud and Upstash accounts (none available while building). PgBouncer stood in for Neon's pooler. TLS to Redis is covered by unit tests only.

### D35. Running on real models (Groq gpt-oss, Gemini)
- **Fast model:** `groq/openai/gpt-oss-20b` is now the default. `llama-3.1-8b-instant` isn't available to every Groq account.
- **Reasoning effort:** gpt-oss models are reasoning models, and the right level depends on the task.
  - Fast tasks use `FAST_REASONING_EFFORT=low`. With the provider default and a small `max_tokens`, they spent the whole budget thinking and returned empty text (starter questions came back empty).
  - Answers use `LLM_REASONING_EFFORT=medium`. At low effort, "who is the author of the anime Black Clover?" was refused even though the context said the manga it adapts was written by Yūki Tabata; at medium effort it answered and noted the distinction.
  - Providers that don't support the parameter drop it.
- **Answer prompt v2** (`answer_v2.md`): read questions generously (typos, close wording, an adaptation versus its original), and say "couldn't find" only when the sources have nothing relevant. Answering only from the sources, with citations, is unchanged.
- **Citation markers:** gpt-oss writes citations as `【1】` or `【1†L3-L5】`. The API normalises these to `[1]` before resolving and saving citations, and the web app does the same while streaming. The prompt asks for plain `[1]` too.
- **Citation narrowing:** words shared by many sentences of a passage ("page", the document's title) now count less, and words with digits count more. "Page 7 mentions Marker007" therefore points at the Marker007 sentence on page 7, not at "This is page 1 of the field guide".
- **Free-plan limits:** Groq's free plan allows 8,000 tokens per minute for gpt-oss-120b. The local and production env files lower the passage budget (6 passages, 3,500 tokens), and the Gemini fallback answers when Groq is rate-limited. Multiple keys are not rotated: Groq's limits apply per organisation, and spreading load across accounts to get around them isn't something the app should do.
- **Email:** port 465 (implicit TLS, as Gmail lists first) is supported by both apps alongside STARTTLS on 587.
- **Verified with:** real keys locally. Ingestion, starter questions, answers with citations, "couldn't find" and the Phase 1 browser tests passed. Neon, Redis Cloud and Backblaze B2 were each checked directly.

### D36. No dash-joined clauses in answers; plain heading names
- Answer prompt v3 asks for commas, colons, parentheses or separate sentences instead of em/en dashes joining clauses. As a safety net, both the API (before saving) and the web app (while streaming) turn such dashes into commas. Number ranges like "2017–2021" or "pp. 3–4" keep their dash.
- Markdown emphasis is removed from heading names when importing (`*Black Clover*` → `Black Clover`), and from older sources' heading paths when they're displayed.

### D37. Local development can use the cloud services (same as production)
- **What:** `infra/docker-compose.cloud.yml` layers on the dev Compose file. api, worker and web still run locally with hot reload, but Postgres, Redis, file storage and email come from the production services in `infra/prod.env` (Neon, Redis Cloud, Backblaze B2, Gmail). The local postgres/redis/minio/mailpit containers aren't started. The project owner's local `service.sh` (git-ignored) uses this mode when `infra/prod.env` exists, and `--local` switches back.
- **Why:** the project owner prefers one set of services over local containers.
- **Trade-offs, accepted by the owner:**
  - Local testing reads and writes production data, and local and server workers share one Redis job queue.
  - The services are in Frankfurt, so from the owner's machine processing a PDF took ~40 s (≈5 s locally) and pages are slower.
  - It saves only ~150 MB of RAM; the big consumer is the web dev server.
- **Safety:** only the data-service settings (`DATABASE_URL`, `REDIS_URL`, `S3_*`, `SMTP_*`) are taken from `prod.env`; the site URLs stay `localhost`. The API tests drop all tables, so `make test-api` starts the local Postgres container, and `conftest.py` refuses any `TEST_DATABASE_URL` that isn't a local host.

### D38. Fewer round trips to a cloud database
- **Statement cache on for Neon's pooler.** D34 turned asyncpg's statement cache off for every transaction-mode pooler. That makes each query three round trips (prepare, describe, execute) instead of one. Neon's pooler runs a PgBouncer that supports prepared statements: measured from the owner's machine, a typical query took ~510 ms with the cache off and ~162 ms with it on. A stress run (90 concurrent transactions × 10 queries, three engines) had no errors. Only Supabase's pooler (or `DATABASE_POOLED=true`) still gets the workaround.
- **The worker reuses connections within a task.** It used NullPool, so every progress update opened a new TLS + SCRAM connection. Each task now has a small pool, disposed when the task ends. Processing the test PDF against the Frankfurt services from the owner's machine went from ~36 s to ~18 s.
- **Location still dominates.** Measured from the owner's machine: Mumbai 25 ms, Singapore 92 ms, Frankfurt 165 ms, Virginia 267 ms per round trip. Neon's free plan also pauses an idle database, and the first query after that took ~3.8 s.

### D39. Landing page, redesigned auth pages, password reset and account settings
- `/` is now a public landing page. Opening your workspace moved to `/app`, which is where sign-in sends you by default.
- The landing page's images are real screenshots of Elucen, captured from a demo workspace with a sample PDF written for it, in light and dark versions (`public/landing/*.webp`). There are no stock photos, invented testimonials or invented numbers.
- Sign in and sign up use a split layout: the form, plus a product panel on large screens. There's a show/hide password button, "Keep me signed in", and a password strength meter.
- **Forgot password:** Better Auth's `sendResetPassword` emails a link that's valid for 1 hour. Resetting signs out every device and sends a "your password was changed" email. The forgot-password page always shows the same confirmation, so it can't be used to find out which emails have accounts. Reset requests are rate-limited.
- **Account settings** (user menu): change name, change password (optionally signing out other devices), and sign out of other devices.

### D40. Landing redesign: Unsplash photos, custom logo, motion
- The landing page and the auth side panel use Unsplash photos (Unsplash License: free for commercial use, attribution not required). They're stored in `apps/web/public/photos`, with credits in `CREDITS.md`. Photos requiring extra attribution (e.g. Mapbox's) were skipped. The product screenshots and the grid background were removed at the owner's request.
- A custom logo replaces the sparkle icon everywhere (header, chat avatar, new-chat screen, favicon `app/icon.svg`). It shows a page of text lines with one highlighted line ending in a citation dot.
- Style (revised at the owner's request): restrained and Notion-inspired. The page is centred and has a bold, tight headline, black buttons, softly tinted feature cards and warm off-white section backgrounds. There are no gradient text, glows, floating cards, rotating words or marquees, and the only motion is a small fade-up as sections scroll into view. The logo is a solid ink tile, inverted in dark mode, with an amber citation dot.
- Structure (after studying notion.com's homepage section by section; only the patterns are reused, none of Notion's copy, logos or illustrations):
  1. Centred hero with a coded product window over a wallpaper photo.
  2. Source-type tiles with three short points.
  3. A hub section: source cards with counts → Elucen → teams.
  4. "Trust" cards that each contain a small product UI instead of a plain icon.
  5. A horizontal scroller of "who it's for" photo cards with a mini workspace sidebar.
  6. FAQ.
  7. Closing call-to-action with a public-domain quote (Samuel Johnson).
  8. Multi-column footer.

### D41. Web search in chat, and workspace answer preferences
- Web search was planned for the Phase 5 research agent; the owner asked for it in chat now. It's opt-in per question: a "Web" switch in the composer, remembered per workspace in the browser.
- Providers: `WEB_SEARCH_PROVIDER=auto` uses Tavily when `TAVILY_API_KEY` is set, otherwise Groq's built-in `browser_search` tool on gpt-oss (no extra key; the model searches and opens the top pages, and the opened pages' text becomes the results). `off` disables it. Tests and `LLM_FAKE` use a deterministic fake.
- Web results become numbered `<source kind="web">` entries after the workspace passages, with the same untrusted-text wrapping. A separate prompt (`answer_web_v1`) tells the model to prefer the user's documents and use the web to fill gaps. Web citations have no `source_id`/`chunk_id`; they carry `url` and open the page in a new tab.
- A failed web search doesn't fail the answer: it answers from the sources alone. Web search isn't recorded in `usage_events` yet (no usage kind for it).
- Workspaces gained `description`, `starter_questions` (up to 5, shown on the workspace home) and `answer_settings` (`length` brief/balanced/detailed, `language` or auto, `allow_web_search`). Length and language are added to the answer prompt as "Workspace preferences"; the language name is sanitised before it goes into the prompt.
- New endpoints: `GET /workspaces/{id}/usage` (counts for the settings page; any member) and `POST /workspaces/{id}/transfer-ownership` (owner only; the old owner becomes an admin).

### D42. Pages, AI in pages, search, and more source types
- Pages follow the spec's data model (`pages`, `page_content`, `page_versions`, plus `page_links` for backlinks and `favorites`). Sibling order uses fractional-index strings (`app/services/ordering.py`), so a move rewrites one row. Autosave keeps an automatic version at most every 10 minutes of editing; restoring saves the current state first.
- Pages are indexed for chat by reusing ingestion: each page has a hidden `Source` of type `page` (excluded from source lists and counts), re-queued 20 s after a save; unchanged content skips re-embedding. Page passages carry `page_id` in their locator so citations open the page.
- The editor is Tiptap 3 (block nodes, "/" menu via `@tiptap/suggestion`, drag handles, @mentions, Markdown for inserting AI output). Images are stored in the bucket under `page-assets/` and shown through short-lived presigned URLs.
- AI in pages streams into a preview the user inserts, replaces or discards (never edits silently): `/ai/write` (transforms and continue), `/ai/draft` (cited section from sources), `/ai/ask` (answers from the open page).
- Ctrl/Cmd+K search uses Postgres full-text search for passages (no embedding call per keystroke) plus ILIKE on page titles/text, source titles and the caller's chats.
- New source types: audio/video (Groq Whisper, files up to 25 MB, no ffmpeg needed), scanned PDFs (Gemini reads rendered pages, first 40), PowerPoint, Excel, CSV and EPUB. Google Drive import is pending OAuth credentials.

### D43. Staying signed in, line icons for pages, queued emails
- **Sessions:** 30 days, renewed once a day while used. Better Auth's cookie cache (`strategy: "jwt"`, 5 minutes) keeps a signed copy of the session in a cookie, so most session checks skip Postgres (Neon wakes from scale-to-zero slowly). The trade-off: a revoked session can keep working on another device for up to 5 minutes. Database sessions stay, so sign-out and password resets still end other devices' sessions. Sign-in and sign-up check the session on the server and send signed-in visitors on; the landing header gets the signed-in state from the server.
- **Page icons** are Lucide icon names (`lib/page-icons.ts`), picked from a searchable grid. Emoji saved before this map to the closest icon, and unknown values show the plain page icon. Pages made from a template get the template's icon.
- **Invitation emails** go through a Celery `send_email` task (`QueuedEmailSender`), retried with exponential backoff (30 s up to 30 min, 6 retries). Better Auth's own emails (verification, password reset) still send directly from Next.js.
- The web app's Postgres URL asks for `sslmode=verify-full` when it says prefer/require/verify-ca. node-postgres already behaves that way and warned about it on every start.
- `./service.sh start` requests the main routes once in the background, so Next.js dev compiles them before the first real visit.

### D44. Collaboration: live editing, comments, sharing, Drive and Docling
- **Live editing** runs in its own Node service (`apps/collab`, Hocuspocus 4 with Yjs), not inside FastAPI, because the Yjs server side is mature only in JavaScript. It holds no database credentials. It asks the API, through `/v1/internal/collab/*` (protected by `COLLAB_SECRET`, left out of the OpenAPI schema), whether a user's JWT may open a page, loads the page, and saves it back, about 2 s after edits stop (at most every 10 s). The API stays the only place that checks access and writes data.
- The document schema lives in `packages/editor-schema`, shared by the editor and the collab server. The server can then turn the Yjs state into the same page JSON that search, indexing, backlinks and versions already use. Both forms are saved: `page_content.yjs_state` for merging, and the JSON for everything else.
- The first time a page opens live, it's seeded from its JSON. A save over REST (restoring a version, or editing with live editing turned off) clears `yjs_state`, so the next live session starts from the saved JSON and stale Yjs history can't come back. If the collab server can't be reached within 6 s, the page opens read-only from its saved copy rather than allowing edits that would conflict.
- Presence uses Yjs awareness. The server overwrites each client's id, name and avatar with its verified identity, so nobody can appear under someone else's name. The same person in two tabs counts once.
- **Visibility:** `workspace` (default), `private` (only the creator, and it hides all sub-pages too) and `public` (workspace plus a read-only `/share/<token>` page). One rule (`page_access.py`) is applied everywhere: page lists and lookups, search, favourites, trash, backlinks, chat retrieval and page AI. A private page's passages never reach anyone else's answers. Only the creator can make a page private. Public links use a random 24-byte token (32 characters), can be replaced, and the public endpoint is rate-limited and returns presigned image URLs instead of storage keys.
- **Comments** are threads (one level of replies) that may be anchored to text by a `comment` mark carrying the thread id. The mark syncs through Yjs like any text, so the highlight moves with edits. Mentions, replies and new comments notify (mentions first, at most one notification per person per comment), only for people who can see the page. Mentions also send an email through the queue.
- **Versions:** the AI panel saves a version (`reason=ai_edit`) before applying an edit. The history panel shows a block-level diff against the current page.
- **Google Drive import:** the browser gets a short-lived token with the `drive.file` scope (Google Identity Services), and the user picks files in Google Picker. The API downloads the files right away (Docs, Sheets and Slides exported to Word, Excel and PowerPoint), stores them like uploads and queues them. The token isn't stored, so imported files are copies that don't follow later edits in Drive. That avoids keeping long-lived Google credentials. Syncing would need refresh tokens and a scheduler.
- **Docling** is an optional extra (`PDF_PARSER=docling`, image arg `INSTALL_DOCLING`). It's large (PyTorch plus layout models), so it's off by default. When it fails on a file, ingestion falls back to PyMuPDF and the vision OCR.

### D45. Databases: typed properties, views, AI columns and "Ask your database"
- **Rows are pages.** A database is a `pages` row of kind `database`. Each row is a child page of kind `database_row` with a `db_rows` record holding its values. Rows therefore get the editor, comments, versions, sharing, backlinks and chat indexing with no extra work: the indexed text starts with the row's properties. Rows don't show in the sidebar tree, and nothing but rows can sit inside a database.
- **Values live in one JSONB column** (`db_rows.values`, keyed by property id), and properties and views are their own tables (`db_properties`, `db_views`). Ten types: text, number, select, multi-select, date, person, checkbox, URL, relation and AI. Select values store option ids, so renaming an option doesn't touch rows. A type change converts values where it can (option names carry across). Limits: 60 properties, 20 views and 2,000 rows per database.
- **One query engine** (`services/db_query.py`) runs filters and sorts for views, for the API and for AI. Its input is a Pydantic model: one level of AND/OR groups, operators allowed per type, and relative date ranges (`this_week` starts Monday in the user's local date, which the browser sends). It builds SQLAlchemy expressions over the JSONB values, with numeric casts, select sorting by option order, nulls last, and escaped ILIKE.
- **"Ask your database" never runs SQL from the model.** The model sees the schema as text and returns JSON. That JSON is validated against the same `ViewQuery` model (property names are resolved to ids, and option names to option ids). On a validation error it is retried once with the error, and otherwise refused. Only validated queries reach the engine. The answer can be saved as a view.
- **AI columns** are filled by a Celery task (`fill_ai_column`) that runs up to 4 cells in parallel and commits each cell as it finishes. It publishes progress over workspace SSE, so the table fills in live and the header shows "Filling n cells". The run state is kept in the property's config, and only one run per column is allowed at a time. Each cell stores a hash of its input: "Fill empty" skips filled cells, and auto-update refills a cell only when its input changed. Row edits queue a refill after 30 s (debounced through `ai_meta._queued`), so typing doesn't start a model call per keystroke. Every cell records an `ai_column` usage event.
- **Templates** (Empty, Papers, Project tracker, Reading list, Meeting notes) and "Describe it" share one `DatabaseSpec` model. For a prompt, the model designs a spec, which is validated (types, option colours, view settings) before anything is created.
- Board drag and drop and calendar drag use native HTML5 drag events: no drag-and-drop library was added.

### D46. AI extras: research agent, audio overviews, flashcards and quizzes
- **Research agent** uses LangGraph (the only LangChain-family dependency, as the spec allows). It is a state machine: `plan → (search_sources | web_search) → read → … → draft → critique → (more research | finalize)`. Tools are the workspace's hybrid retrieval (the chat pipeline, with the viewer's page visibility), web search (the configured provider), and fetching a URL through the SSRF-guarded fetcher used for link sources. The model's plans and reviews are JSON validated with Pydantic. Passages go in as numbered, untrusted `<source>` blocks.
- Runs execute in Celery (`run_research`), not in the request. Each step is an `agent_steps` row, published as an `agent` event on the workspace stream, so the timeline is live and survives reloads. Limits: a step cap, a token budget and a timeout (`RESEARCH_*`). The agent stops researching once 60% of the token budget or time is used, or when it is close to the step cap, then writes with what it has. Running out of time or steps mid-draft fails the run with a clear message. A run can be stopped (checked before every step). At most two runs per person go at once. The critique allows one revision.
- The report is a new page. Markdown is converted on the server to the editor's document JSON (`markdown_doc.py`). Citations are renumbered 1..n in order of use, with a "Sources" list linking to the source page or the web URL. The page is indexed like any page, so chat can cite it. Usage is one `agent` usage event per run (tokens in and out), plus embedding usage.
- **Audio overviews:** the model writes a two-host script (validated JSON, 14–30 lines) from an even sample of the chosen sources. Each line is spoken by a pluggable TTS provider: Edge TTS by default (free, no key), OpenAI `tts-1` when its key is set, or a fake in tests. ffmpeg decodes each clip to PCM. Line start and end times come from sample counts, so the synced transcript is exact. Clips are joined with short pauses and encoded once to a 64 kbps MP3 in object storage. ffmpeg comes from `imageio-ffmpeg` (a static build in the wheel), so no system package is needed. Edge rate-limits bursts, so it speaks two lines at a time, with retries. The web CSP gained `media-src` for the storage origin.
- **Study sets:** flashcards or 4-option quizzes from the same source sample. Every item must name the passage it came from, which becomes a normal citation (it opens the source viewer). Answer indexes and distinct options are validated, with one retry. Practice scores are stored per person (`progress[user_id]` holds best, last and attempts). Any member can practise; editors make sets; the creator or an admin can delete them.
- New usage kinds: `agent`, `tts` (characters spoken, counted in `tokens_in`).

### D47. Production: billing, API keys, tracing, errors, evals, analytics and backups
- **Billing** uses Stripe Checkout to subscribe and the Customer Portal for everything after (switching plans, cards, cancelling), so the app never handles card details or plan-change logic. A workspace has one `subscriptions` row. Its `plan` follows the subscription through webhooks, and paid limits apply while the status is active, trialing or past_due (Stripe retries payments meanwhile). Webhooks are checked against the endpoint's signing secret (5-minute tolerance). Each event id goes in `stripe_events` before it's applied, so redeliveries are no-ops. Subscription events carry the whole subscription and are applied latest-wins (`last_event_at`), so out-of-order deliveries can't undo a newer state. With no Stripe keys, billing is off and everyone is on Free.
- **Limits** (`services/plans.py`) are checked in the API before work starts, from the database and `usage_events`: sources and storage on upload and add, seats (members plus pending invitations) on invite, and monthly AI tokens (chat, agent, AI columns, evals; not embeddings or speech) on every AI endpoint through one `AIBudget` dependency, plus queued AI-column fills. Over a limit the API answers 402 `plan_limit` with the limit, maximum and usage. Work already running isn't cut off mid-way, so a month can overshoot by one answer or run.
- **API keys** look like `elk_<8 hex>_<secret>`. Only a SHA-256 hash is stored (the secret is 256 random bits, so a slow hash adds nothing), and the full key is shown once. A key acts as its creator with their *current* role, so demoting or removing that member immediately limits or kills the key. Keys work only on `/v1/api/*`, not the app's own routes, so a leaked key can add sources and ask questions but can't delete or reshare anything. Each key has its own rate limit. `POST /api/ask` runs the chat pipeline and returns the whole cited answer as JSON. It's saved as a conversation of the creator, so follow-ups work.
- **Tracing** wraps each model (chat, fast, embeddings, rerank, web search, TTS, transcription, OCR) once in `build_ai_services`, so no call site can forget. The feature, workspace and user come from a context variable. The API sets it from the route's operation id in the role check, and worker tasks set it for their job. Traces go straight to Langfuse's public ingestion API, batched by a daemon thread, rather than through the Langfuse SDK. That works the same in the API's event loop and in worker tasks that each run their own `asyncio.run`, and never blocks a request. Cost comes from LiteLLM's price list. Tracing never raises.
- **Sentry** in the API, the worker and Next.js (server and browser). Expected 4xx errors are dropped. The browser SDK is loaded only when a DSN is set, which keeps 92 kB out of every page otherwise.
- **Evals** use Ragas 0.4 metrics (faithfulness, answer relevancy, context precision and recall), but judged by *our* chat model and embedder through small adapters, so judging uses the same fallback chain and is traced. A run answers each case with the live retrieval and answer prompt (no history, no web), stores per-case answers, passages and scores, and averages them. Runs are compared side by side per case. Context precision and recall need a reference answer and are left empty without one. Runs are background jobs, one at a time per set, and count as `eval` usage. Ragas adds about 300 MB to the API image. It is imported only when a run starts.
- **Analytics** are computed on request from `messages`: questions per day, distinct askers and conversations, ratings, latency, the most-cited sources (from answers' citation JSON), and unanswered questions (answers that say "I couldn't find this", or got a thumbs-down). Conversations are private, so admins see aggregates and question text only, never who asked or the answers.
- **Backups:** Neon's point-in-time history covers mistakes. `infra/backup.sh` covers losing the provider: a nightly `pg_dump` (custom format, verified by listing it), kept on the VM and copied to a separate bucket with its own token. It runs `pg_dump` in a container matching the server's major version, and restores (to a new database first) with `--restore`.
