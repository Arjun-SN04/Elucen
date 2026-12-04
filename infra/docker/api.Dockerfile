# syntax=docker/dockerfile:1.7
# Elucen API (FastAPI). Build context: repo root.
#   dev  — hot reload, dev dependencies (docker compose)
#   prod — slim runtime, non-root

FROM python:3.12-slim AS base
COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /uvx /bin/
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH=/opt/venv/bin:$PATH
WORKDIR /repo/apps/api
COPY apps/api/pyproject.toml apps/api/uv.lock apps/api/.python-version ./

FROM base AS dev
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-install-project
COPY apps/api ./
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]

FROM base AS prod
# INSTALL_DOCLING=true adds layout-aware PDF parsing (about 2 GB more). Then set PDF_PARSER=docling.
ARG INSTALL_DOCLING=false
RUN --mount=type=cache,target=/root/.cache/uv \
    if [ "$INSTALL_DOCLING" = "true" ]; then extra="--extra docling"; else extra=""; fi && \
    uv sync --frozen --no-dev --no-install-project $extra
COPY apps/api/app ./app
COPY apps/api/migrations ./migrations
COPY apps/api/alembic.ini ./
RUN useradd --system --uid 10001 elucen
USER elucen
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
