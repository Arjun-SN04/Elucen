# Deploying Elucen (single VM)

This runs the whole stack on one Linux VM with Docker: Caddy (HTTPS), web, API, worker,
Postgres with pgvector, and Redis. Uploaded files live in Cloudflare R2 (any S3-compatible
storage works). It suits a demo or a small team; see "Going further" for larger setups.

## What you need

- A VM with 2+ vCPUs, 4 GB RAM and 20 GB disk (Ubuntu 24.04 or similar), with Docker Engine and the Compose plugin.
- A domain name with an `A` (and optionally `AAAA`) record pointing at the VM. Ports 80 and 443 must be open.
- A Cloudflare R2 bucket and an API token with read/write access to it.
- An SMTP provider for verification and invitation emails (for example Postmark, Resend, SES or Mailgun).
- AI keys: Groq (answers) and Gemini (embeddings) with the default models; see `.env.example`.

## 1. Storage: R2 bucket and CORS

Browsers upload files straight to R2 with presigned URLs, and the PDF viewer downloads them
from R2, so the bucket needs a CORS policy for your domain. In the R2 dashboard (bucket →
Settings → CORS policy):

```json
[
  {
    "AllowedOrigins": ["https://elucen.example.com"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

Create an R2 API token (Object Read & Write, limited to the bucket) and note the access key
id, secret and the S3 endpoint `https://<account-id>.r2.cloudflarestorage.com`.

## 2. Configure

```bash
git clone <your repo> elucen && cd elucen
cp infra/prod.env.example infra/prod.env
```

Fill in every value in `infra/prod.env`: domain, secrets (`openssl rand -base64 32` for
`BETTER_AUTH_SECRET`, `openssl rand -hex 24` for `POSTGRES_PASSWORD`), R2, SMTP and AI keys.
`infra/prod.env` is git-ignored; keep it out of version control.

## 3. Start

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env up -d --build
```

On the first start:

- `web-migrate` creates Better Auth's tables, then exits.
- `api` applies the Alembic migrations, then starts.
- Caddy obtains a TLS certificate for `DOMAIN` (this needs DNS to point at the VM already).

Check it:

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env ps
curl https://elucen.example.com/v1/health        # {"status":"ok"}
curl https://elucen.example.com/v1/ready         # {"status":"ok"} once Postgres is reachable
```

Then sign up at `https://elucen.example.com`.

The API is served under `/v1` on the same origin as the web app, so there is no
cross-origin API traffic in production. The interactive API docs (`/docs`) are disabled.

## Updating

```bash
git pull
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env up -d --build
```

Migrations run automatically on start (Alembic for the API, Better Auth for the web app).

## Backups

Postgres holds everything except uploaded files, which are in R2. Back up the database daily, for example with a cron job:

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env exec -T postgres \
  pg_dump -U elucen -Fc elucen > "elucen-$(date +%F).dump"
```

Restore with `pg_restore -U elucen -d elucen --clean`. Copy dumps off the VM (for example to
another R2 bucket). Redis holds only queues and rate-limit counters, so losing it is harmless.

## Logs

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env logs -f api worker web
```

The API and worker log one JSON line per event, with a `request_id` that matches the
`X-Request-ID` response header.

## Going further

- Run Postgres on a managed service (it needs the `vector` extension), and point `DATABASE_URL` at it.
- Scale the worker (`--scale worker=3`) for heavy ingestion; uploads are processed in parallel.
- Put the VM behind Cloudflare. Caddy keeps working with "Full (strict)" TLS.
