# Elucen web

Next.js 15 (App Router) app: the UI, plus authentication through [Better Auth](https://better-auth.com).

## Run

```bash
pnpm install                 # from the repo root
pnpm --filter web auth:migrate
pnpm --filter web dev        # http://localhost:3000 (expects the API at NEXT_PUBLIC_API_URL)
```

Environment comes from the repo-root `.env` (loaded in `next.config.ts`).

## Layout

| Path | What |
| --- | --- |
| `app/(auth)/` | Sign in, sign up and verify-email pages |
| `app/(app)/w/[workspaceId]/` | Workspace shell, home, sources, chat, settings and members pages |
| `app/invite/[token]/` | Accept-invitation page |
| `app/api/auth/[...all]/` | Better Auth handler (sessions, OAuth, `/token`, `/jwks`) |
| `lib/auth.ts` | Better Auth server config (email/password with verification, Google, GitHub, JWT plugin) |
| `lib/api.ts` | Typed API client (`@elucen/api-client`) with in-memory JWT caching |
| `hooks/` | TanStack Query hooks for workspaces, sources and chat; `use-workspace-events.ts` keeps the progress stream open; `use-chat.ts` follows answer streams |
| `components/sources/` | Sources list, uploads (presigned PUT with progress), links, source detail |
| `components/chat/` | Conversation list, composer, scope picker, answers with citation pills |
| `components/viewer/` | Source viewer: PDF (react-pdf) at the cited page, highlighted text, YouTube at the cited time |
| `components/ui/` | shadcn/ui components (Radix) |
| `stores/` | Zustand UI state (last opened workspace, source viewer, pending question) |
| `middleware.ts` | Redirects to sign-in when there's no session cookie (real authorization happens in the API) |
| `scripts/seed.ts` | Creates a demo user and workspace (`make seed`) |

Next.js never queries domain tables. All workspace data goes through the API.

## Checks

```bash
pnpm lint && pnpm typecheck
pnpm test                    # Vitest + Testing Library
pnpm e2e                     # Playwright; needs the full stack and Mailpit (`make up`)
```

The e2e tests upload `e2e/fixtures/field-guide.pdf` (12 pages; page N contains the word MarkerNNN). CI runs them with `LLM_FAKE=true`.
