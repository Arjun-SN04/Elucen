# syntax=docker/dockerfile:1.7
# Elucen collaboration server (Hocuspocus). Build context: repo root.
#   dev  — tsx watch with the source bind-mounted (docker compose)
#   prod — one bundled file (esbuild), non-root

FROM node:24-alpine AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/collab/package.json apps/collab/
COPY packages/api-client/package.json packages/api-client/
COPY packages/editor-schema/package.json packages/editor-schema/
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --filter "collab..."

FROM deps AS dev
COPY packages/editor-schema packages/editor-schema
COPY apps/collab apps/collab
EXPOSE 1234
CMD ["pnpm", "--filter", "collab", "dev"]

FROM dev AS build
RUN pnpm --filter collab build

FROM node:24-alpine AS prod
ENV NODE_ENV=production COLLAB_PORT=1234
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/collab/dist/main.mjs ./main.mjs
USER node
EXPOSE 1234
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:1234/health || exit 1
CMD ["node", "main.mjs"]
