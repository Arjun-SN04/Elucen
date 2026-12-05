# syntax=docker/dockerfile:1.7
# Elucen web (Next.js). Build context: repo root.
#   dev  — `next dev` with the source bind-mounted (docker compose)
#   prod — Next.js standalone output, non-root

FROM node:24-alpine AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/collab/package.json apps/collab/
COPY packages/api-client/package.json packages/api-client/
COPY packages/editor-schema/package.json packages/editor-schema/
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --filter "web..."

FROM deps AS dev
COPY packages packages
COPY apps/web apps/web
EXPOSE 3000
CMD ["pnpm", "--filter", "web", "dev"]

FROM deps AS build
COPY packages packages
COPY apps/web apps/web
# Public (browser) config and the security headers (CSP) are fixed at build time.
ARG NEXT_PUBLIC_API_URL=http://localhost:8000
ARG NEXT_PUBLIC_MAX_UPLOAD_MB=50
ARG NEXT_PUBLIC_COLLAB_URL=
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID=
ARG NEXT_PUBLIC_GOOGLE_API_KEY=
ARG NEXT_PUBLIC_GOOGLE_APP_ID=
ARG NEXT_PUBLIC_SENTRY_DSN=
ARG S3_PUBLIC_ENDPOINT_URL=http://localhost:9000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_MAX_UPLOAD_MB=$NEXT_PUBLIC_MAX_UPLOAD_MB \
    NEXT_PUBLIC_COLLAB_URL=$NEXT_PUBLIC_COLLAB_URL \
    NEXT_PUBLIC_GOOGLE_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_CLIENT_ID \
    NEXT_PUBLIC_GOOGLE_API_KEY=$NEXT_PUBLIC_GOOGLE_API_KEY \
    NEXT_PUBLIC_GOOGLE_APP_ID=$NEXT_PUBLIC_GOOGLE_APP_ID \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    S3_PUBLIC_ENDPOINT_URL=$S3_PUBLIC_ENDPOINT_URL
# Placeholders so route modules can be evaluated during the build; real values
# are provided at runtime.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build \
    BETTER_AUTH_SECRET=build-time-placeholder-secret \
    BETTER_AUTH_URL=http://localhost:3000 \
    pnpm --filter web build

# One-shot job: create/upgrade Better Auth's tables (`docker compose run --rm web-migrate`).
FROM build AS migrate
CMD ["pnpm", "--filter", "web", "auth:migrate"]

FROM node:24-alpine AS prod
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
