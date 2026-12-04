# Elucen — common development commands. Run `make help` for the list.
# Config comes from the repo-root .env (copy .env.example); each app loads it itself.

SHELL := /bin/bash
# Compose would otherwise look for .env next to the compose file (infra/), not the repo root.
COMPOSE := docker compose -f infra/docker-compose.yml $(if $(wildcard .env),--env-file .env)
API := cd apps/api &&

.DEFAULT_GOAL := help
.PHONY: help setup install up infra down logs dev dev-api dev-web migrate seed \
        test test-api test-web e2e lint typecheck fmt gen-client check

help: ## Show this help
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

setup: ## First-time setup: create .env, install dependencies
	@test -f .env || (cp .env.example .env && sed -i.bak "s|^BETTER_AUTH_SECRET=.*|BETTER_AUTH_SECRET=$$(openssl rand -base64 32)|" .env && rm -f .env.bak && echo "Created .env")
	$(MAKE) install

install: ## Install JS and Python dependencies
	pnpm install
	$(API) uv sync

up: ## Start the full stack in Docker (postgres, redis, minio, mailpit, api, worker, web)
	@# --renew-anon-volumes: rebuilds node_modules/.next inside the web container after dependency changes.
	$(COMPOSE) up -d --build --renew-anon-volumes

infra: ## Start only infrastructure (postgres, redis, minio, mailpit) for running apps locally
	$(COMPOSE) up -d --wait postgres redis minio mailpit
	$(COMPOSE) up -d minio-init

down: ## Stop the Docker stack
	$(COMPOSE) down

logs: ## Tail Docker logs
	$(COMPOSE) logs -f --tail=100

dev: infra migrate ## Run infra in Docker and api + worker + web + collab locally with hot reload
	$(MAKE) -j4 dev-api dev-worker dev-web dev-collab

dev-api: ## Run the API locally (http://localhost:8000)
	$(API) uv run uvicorn app.main:app --reload --port 8000 --timeout-graceful-shutdown 3

dev-worker: ## Run the Celery worker locally (restarts on code changes)
	$(API) uv run watchfiles --filter python "celery -A app.worker.celery_app worker --loglevel=INFO --concurrency=2" app

dev-web: ## Run the web app locally (http://localhost:3000)
	pnpm --filter web dev

dev-collab: ## Run the live-editing server locally (ws://localhost:1234; needs COLLAB_SECRET in .env)
	cd apps/collab && pnpm exec tsx watch --env-file=../../.env src/main.ts

migrate: ## Apply database migrations (Alembic + Better Auth tables)
	$(API) uv run alembic upgrade head
	pnpm --filter web auth:migrate

seed: ## Create a demo user + workspace (needs the API running)
	pnpm --filter web seed

test: test-api test-web ## Run all unit/integration tests

test-api: ## API tests (starts the local test Postgres; never uses the cloud database)
	@# The tests drop and recreate every table, so they only ever run against the local
	@# Postgres container's elucen_test database, even when the app itself uses Neon.
	$(COMPOSE) up -d --wait postgres
	$(API) uv run pytest

test-web: ## Web, collab server and editor schema unit tests (Vitest)
	pnpm --filter web --filter collab --filter @elucen/editor-schema test

e2e: ## Playwright end-to-end tests (needs the full stack: `make up`)
	pnpm --filter web e2e

lint: ## Lint Python and TypeScript
	$(API) uv run ruff check . && uv run ruff format --check .
	pnpm -r lint

typecheck: ## Type-check Python (mypy strict) and TypeScript
	$(API) uv run mypy
	pnpm -r typecheck

fmt: ## Auto-format Python
	$(API) uv run ruff check --fix . && uv run ruff format .

gen-client: ## Regenerate the TS API client from the FastAPI OpenAPI schema
	$(API) uv run python -m scripts.export_openapi ../../packages/api-client/openapi.json
	pnpm --filter @elucen/api-client generate

check: lint typecheck test ## Everything CI runs (except e2e)
