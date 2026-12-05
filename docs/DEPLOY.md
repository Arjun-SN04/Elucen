# Deploying Elucen

Elucen runs on one small VM, and its data lives in managed cloud services:

| Part | Runs on | Suggested service (free tier) |
| --- | --- | --- |
| Web, API, worker, live editing (collab), HTTPS (Caddy) | Your VM, in Docker | Hetzner, DigitalOcean, Lightsail… (2 GB RAM) |
| Postgres with pgvector | Cloud | [Neon](https://neon.tech): 0.5 GB |
| Redis (job queue, progress events, rate limits) | Cloud | [Redis Cloud](https://redis.io/cloud): 30 MB, or [Upstash](https://upstash.com) |
| Uploaded files | Cloud | [Cloudflare R2](https://developers.cloudflare.com/r2/): 10 GB |
| Email (verification, invitations) | Cloud | [Resend](https://resend.com): 3,000/month |
| AI | Cloud | [Groq](https://console.groq.com/keys) (answers), [Gemini](https://aistudio.google.com/apikey) (embeddings) |

Nothing stateful runs on the VM, so you can replace or resize it without losing data. All
settings go in `infra/prod.env`; start from the template:

```bash
cp infra/prod.env.example infra/prod.env
```

Pick the **same region** for the VM, Neon and Redis (for example Frankfurt / `eu-central-1`).
Every request talks to the database, so distance adds latency.

## 1. Database: Neon

1. Sign up at https://neon.tech and create a project (Postgres 16 or newer, in your region).
2. In the dashboard open **Connect**. Choose the **Pooled connection** and copy the string.
   It looks like
   `postgresql://user:password@ep-xxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require`.
3. Paste it as is into `prod.env`:
   ```
   DATABASE_URL=postgresql://user:password@ep-xxx-pooler....neon.tech/neondb?sslmode=require&channel_binding=require
   ```

You don't need to change the URL. Both apps translate it for their drivers (D34, D38). The first start creates the
`vector` extension and every table.

*Other providers:* any Postgres 16+ with the `vector` extension works, for example Supabase,
AWS RDS or Google Cloud SQL. Supabase's pooler is detected automatically. For another
transaction-mode pooler without prepared-statement support, set `DATABASE_POOLED=true`.

## 2. Redis: Redis Cloud (or Upstash)

The worker waits for jobs with a blocking call that repeats every few seconds, which adds up to
tens of thousands of Redis commands a day even when idle. Choose a plan that doesn't count commands:

- **Redis Cloud** (free 30 MB): create a database at https://redis.io/cloud in your region,
  then copy its public endpoint and default user password. Use TLS if the database offers it:
  `REDIS_URL=rediss://default:<password>@<endpoint>:<port>`. Otherwise use `redis://…`.
- **Upstash:** create a database at https://upstash.com and copy the TLS URL
  (`rediss://default:<password>@<name>.upstash.io:6379`). The free tier's daily command limit
  is too low for an always-on worker, so use pay-as-you-go or a fixed plan.

```
REDIS_URL=rediss://default:<password>@<host>:<port>
```

TLS (`rediss://`) is verified with the system's certificate store.

## 3. Files: Cloudflare R2

1. In the Cloudflare dashboard open **R2 → Create bucket**, name it `elucen`.
2. **R2 → Manage R2 API tokens → Create API token**: permission *Object Read & Write*, limited
   to the `elucen` bucket. Copy the access key id and secret.
3. Note the S3 endpoint: `https://<account-id>.r2.cloudflarestorage.com`.
4. Bucket → **Settings → CORS policy**. Browsers upload straight to R2, and the PDF viewer reads from it:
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

```
S3_ENDPOINT_URL=https://<account-id>.r2.cloudflarestorage.com
S3_PUBLIC_ENDPOINT_URL=https://<account-id>.r2.cloudflarestorage.com
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
S3_BUCKET=elucen
S3_REGION=auto
```

## 4. Email: Resend

1. Sign up at https://resend.com, add your domain, and create the DNS records it lists (SPF/DKIM).
2. Create an API key; it is the SMTP password.

```
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_USER=resend
SMTP_PASSWORD=re_...
SMTP_FROM="Elucen <no-reply@yourdomain.com>"
SMTP_STARTTLS=true
```

## 5. AI keys

`GROQ_API_KEY` from https://console.groq.com/keys and `GEMINI_API_KEY` from
https://aistudio.google.com/apikey. `COHERE_API_KEY` (reranking) is optional.

## 6. Domain and secrets

1. Point an `A` record for your domain (for example `elucen.example.com`) at the VM's IP.
2. Fill in the site settings, all with the same `https://` address:
   ```
   DOMAIN=elucen.example.com
   ACME_EMAIL=you@example.com
   WEB_ORIGIN=https://elucen.example.com
   BETTER_AUTH_URL=https://elucen.example.com
   AUTH_JWT_ISSUER=https://elucen.example.com
   AUTH_JWT_AUDIENCE=https://elucen.example.com
   ```
3. Generate the sign-in secret on the VM: `openssl rand -base64 32` → `BETTER_AUTH_SECRET=`.
4. Generate the live-editing secret: `openssl rand -base64 36` → `COLLAB_SECRET=`. The collab
   server uses it to call the API's internal endpoints. Caddy serves it at `wss://<domain>/collab`.

Optional Google/GitHub sign-in: create OAuth apps with the callback URLs
`https://<domain>/api/auth/callback/google` and `/api/auth/callback/github`.

Optional **Google Drive import**: in the same Google Cloud project, enable the *Google Drive API*
and the *Google Picker API*. Add `https://<domain>` to the OAuth client's *Authorized JavaScript
origins*. Create an API key restricted to those two APIs and to your domain. Then set
`NEXT_PUBLIC_GOOGLE_CLIENT_ID` (the OAuth client ID), `NEXT_PUBLIC_GOOGLE_API_KEY` and
`NEXT_PUBLIC_GOOGLE_APP_ID` (the project number). They're built into the web image, so rebuild
after changing them. The app asks only for the `drive.file` scope, which reads just the files a
user picks, and it doesn't store Google tokens.

Optional **Docling** for complex PDFs (multi-column layouts, tables, scans): build with
`INSTALL_DOCLING=true docker compose ... build api worker` and set `PDF_PARSER=docling`. It adds
about 2 GB to the image and needs a VM with **4 GB RAM** or more. Without it, PDFs use PyMuPDF,
and scanned pages are read by the Gemini OCR model.

## 7. The VM

Any Linux VM with **2 GB RAM** (1 vCPU is fine to start) and ports 80 and 443 open. Install
Docker Engine with the Compose plugin (https://docs.docker.com/engine/install/), then:

```bash
git clone <your repo> elucen && cd elucen
# copy your filled-in infra/prod.env onto the VM (it is git-ignored)
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env up -d --build
```

The first build takes a few minutes. On start:

- `migrate` applies the database migrations, then exits.
- `web-migrate` creates Better Auth's tables, then exits.
- `api`, `worker`, `web` and `collab` start.
- Caddy gets a TLS certificate for `DOMAIN`.

Check it:

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env ps
curl https://elucen.example.com/v1/ready      # {"status":"ok"} means the database is reachable
```

Then sign up at `https://elucen.example.com`.

### Memory

Measured with the production images (idle, after a few requests): API about 390 MB, worker
about 385 MB, web about 55 MB, plus Caddy and the collab server (not yet measured). That's under 1 GB in total. The defaults suit a 2 GB VM: one API process (`API_WORKERS=1`), one worker process
(`WORKER_CONCURRENCY=1`) and a 384 MB heap cap for the web server (`WEB_MAX_HEAP_MB`). On a
bigger VM, raise them in `prod.env`, for example `API_WORKERS=2` and `WORKER_CONCURRENCY=2`.
Building the images uses more memory than running them. If a build fails on a 2 GB VM, add swap
(`sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`),
or build elsewhere and push the images to a registry.

## 8. Optional services

### Billing: Stripe

Without Stripe keys every workspace stays on Free and billing is hidden. To sell Pro and Team:

1. In the Stripe dashboard (start in **test mode**) create two products with recurring prices,
   for example Pro and Team, and copy their price ids (`price_…`).
2. **Developers → API keys**: copy the secret key (`sk_test_…`, later `sk_live_…`).
3. **Developers → Webhooks → Add endpoint**: `https://<domain>/v1/billing/webhook`, with the
   events `checkout.session.completed` and `customer.subscription.created`, `.updated` and
   `.deleted`. Copy its signing secret (`whsec_…`).
4. **Settings → Billing → Customer portal**: turn it on and allow switching between your two
   prices and cancelling.
5. Fill in `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO` and
   `STRIPE_PRICE_TEAM`, and restart.

Workspace owners then upgrade from **Settings → Plan and billing**. Test with the card
`4242 4242 4242 4242`. The plan changes when the webhook arrives, usually within seconds. Plan
limits (sources, storage, monthly AI tokens, members) are in `apps/api/app/services/plans.py`.

Locally, forward webhooks with the Stripe CLI:
`stripe listen --forward-to localhost:8000/v1/billing/webhook` (it prints the `whsec_…` to use).

### Tracing: Langfuse

Every AI call (chat, embeddings, reranking, speech, OCR, web search) is traced with its feature,
workspace, user, model, tokens, cost and latency. Create a project at
https://cloud.langfuse.com (or self-host), copy its public and secret keys into
`LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`, set `LANGFUSE_HOST` for your region, and
restart. Traces are named after the feature (for example `sendMessage`, `research`, `eval`) and
tagged with the workspace.

### Errors: Sentry

Create a project at https://sentry.io and copy its DSN into `SENTRY_DSN` (API, worker and web
server) and `NEXT_PUBLIC_SENTRY_DSN` (browsers). The browser DSN is built into the web image, so
rebuild after setting it. `SENTRY_TRACES_SAMPLE_RATE` (0 to 1) turns on performance tracing.
Expected errors (4xx) aren't reported.

### Public API and evals

Workspace admins create API keys in **Settings → API keys**; see [PUBLIC_API.md](PUBLIC_API.md).
**Evals** (admins) answer a set of test questions with the live pipeline and score them with
Ragas, using the configured chat model as the judge. Judging takes several model calls per
question (one per retrieved passage for context precision); a test run used about 8,000 tokens
per question. Runs count against the workspace's monthly AI tokens and can hit a free Groq plan's
per-minute limit (calls then fall back to the next model).

## Updating

```bash
git pull
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env up -d --build
```

Migrations run automatically before the API and web start.

## Backups

The database is the only thing to back up: files live in R2, and Redis only holds queues and
counters.

**Neon's own history.** Neon keeps point-in-time history (restore or branch from the dashboard;
how far back depends on the plan). That covers mistakes made in the app.

**Your own nightly dumps** (`infra/backup.sh`) cover losing the Neon project or account. The
script needs only Docker: `pg_dump` runs in a container matching the server's Postgres version.
It checks that each dump can be read, keeps `BACKUP_KEEP_DAYS` days of them in `BACKUP_DIR`, and
copies each to a bucket when `BACKUP_S3_*` is set.

1. In Cloudflare, create a second bucket (for example `elucen-backups`) and an API token with
   *Object Read & Write* on it only. A separate bucket and token mean a leaked app key can't
   delete the backups.
2. In `prod.env` set `BACKUP_DATABASE_URL` to Neon's **direct** connection string (in
   **Connect**, turn off *Connection pooling*; `pg_dump` doesn't work through the pooler), and the
   `BACKUP_S3_*` settings:
   ```
   BACKUP_DATABASE_URL=postgresql://user:password@ep-xxx.eu-central-1.aws.neon.tech/neondb?sslmode=require
   BACKUP_S3_BUCKET=elucen-backups
   BACKUP_S3_ENDPOINT_URL=https://<account-id>.r2.cloudflarestorage.com
   BACKUP_S3_ACCESS_KEY_ID=...
   BACKUP_S3_SECRET_ACCESS_KEY=...
   ```
3. Run it once by hand, then schedule it (`crontab -e`):
   ```bash
   sudo mkdir -p /var/backups/elucen && sudo chown $USER /var/backups/elucen
   infra/backup.sh
   # 15 3 * * * cd /home/you/elucen && infra/backup.sh >> /var/log/elucen-backup.log 2>&1
   ```
4. Optional: in the backup bucket, add a lifecycle rule that deletes objects under `db/` after
   30 days.

**Restoring.** Restore into a new, empty database first and check it, rather than over the live
one:

1. In Neon create a branch or a new database, and point `BACKUP_DATABASE_URL` at it (direct
   connection).
2. Fetch the dump if it's only in the bucket:
   `aws s3 cp s3://elucen-backups/db/elucen-<time>.dump . --endpoint-url $BACKUP_S3_ENDPOINT_URL`
   (or download it from the R2 dashboard).
3. `infra/backup.sh --restore elucen-<time>.dump` and type `restore` to confirm. It replaces
   every table in that database.
4. Point `DATABASE_URL` at the restored database (its **pooled** string) and
   `docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env up -d`. Migrations
   bring an older dump up to date on start.

Try a restore once after setting this up: a backup you haven't restored is a hope, not a backup.

**Files.** R2 stores objects durably. For a second copy, sync the bucket elsewhere with `rclone sync`.

## Logs

```bash
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env logs -f api worker web
```

The API and worker log one JSON line per event, with a `request_id` that matches the
`X-Request-ID` response header. Logs are rotated (3 × 10 MB per container).
