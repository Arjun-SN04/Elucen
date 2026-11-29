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
- Defaults to `true`. With `false`, Better Auth signs users in right after sign-up and sends no verification emails. The API also stops requiring `email_verified` to accept an invitation; the invited email still has to match. Both apps refuse `false` when running in production, because then anyone could claim an invitation sent to an address they don't own. API tests always pin it to `true`, so a developer's `.env` can't change their results. The e2e test handles either setting.
