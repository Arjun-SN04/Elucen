#!/usr/bin/env bash
# Nightly database backup: a compressed pg_dump, kept on the VM for BACKUP_KEEP_DAYS days and
# copied to an S3-compatible bucket (e.g. a second Cloudflare R2 bucket) when one is set.
#
#   infra/backup.sh                 # back up now (reads infra/prod.env)
#   infra/backup.sh --restore FILE  # restore a dump into BACKUP_DATABASE_URL (asks first)
#
# Cron (03:15 every night):
#   15 3 * * * cd /home/you/elucen && infra/backup.sh >> /var/log/elucen-backup.log 2>&1
#
# Needs only Docker: pg_dump and the S3 client run in throwaway containers. The Postgres client
# matches the server's major version (or set PG_IMAGE).
set -euo pipefail

cd "$(dirname "$0")"
ENV_FILE=${ENV_FILE:-prod.env}
[[ $ENV_FILE == /* ]] || ENV_FILE="./$ENV_FILE"
[[ -f $ENV_FILE ]] || { echo "Missing $ENV_FILE" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

DB_URL=${BACKUP_DATABASE_URL:-${DATABASE_URL:?set BACKUP_DATABASE_URL (or DATABASE_URL) in $ENV_FILE}}
# libpq doesn't know SQLAlchemy driver prefixes.
DB_URL=${DB_URL/postgresql+asyncpg:/postgresql:}
DIR=${BACKUP_DIR:-/var/backups/elucen}
KEEP=${BACKUP_KEEP_DAYS:-14}
mkdir -p "$DIR"
if [[ -z ${PG_IMAGE:-} ]]; then
  # Use the client tools of the server's major version.
  major=$(docker run --rm --network host postgres:17 psql -d "$DB_URL" -tAc "show server_version_num" | cut -c1-2)
  PG_IMAGE="postgres:${major:-17}"
fi

s3() {
  docker run --rm -v "$DIR:/backups" \
    -e AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID" -e AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY" \
    -e AWS_DEFAULT_REGION=auto amazon/aws-cli --endpoint-url "$BACKUP_S3_ENDPOINT_URL" "$@"
}

if [[ ${1:-} == "--restore" ]]; then
  FILE=${2:?usage: backup.sh --restore FILE}
  [[ -f $FILE ]] || FILE="$DIR/$FILE"
  [[ -f $FILE ]] || { echo "No such dump: $FILE" >&2; exit 1; }
  shown=$(sed -E 's#//([^:/@]+):[^@]*@#//\1:***@#; s#\?.*##' <<< "$DB_URL")
  echo "This replaces the data in the database at $shown with $(basename "$FILE")."
  read -r -p "Type 'restore' to continue: " answer
  [[ $answer == "restore" ]] || { echo "Cancelled."; exit 1; }
  docker run --rm -i --network host -v "$(cd "$(dirname "$FILE")" && pwd):/backups:ro" "$PG_IMAGE" \
    pg_restore --clean --if-exists --no-owner --no-privileges -d "$DB_URL" "/backups/$(basename "$FILE")"
  echo "Restored. Restart the app: docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env restart"
  exit 0
fi

NAME="elucen-$(date -u +%Y%m%dT%H%M%SZ).dump"
echo "$(date -u +%FT%TZ) dumping to $DIR/$NAME"
docker run --rm --network host -v "$DIR:/backups" "$PG_IMAGE" \
  pg_dump --format=custom --compress=6 --no-owner --no-privileges -d "$DB_URL" -f "/backups/$NAME"
# A dump that can't be listed is broken; fail loudly rather than keep it.
docker run --rm -v "$DIR:/backups:ro" "$PG_IMAGE" pg_restore --list "/backups/$NAME" > /dev/null
echo "$(date -u +%FT%TZ) dump ok ($(du -h "$DIR/$NAME" | cut -f1))"

if [[ -n ${BACKUP_S3_BUCKET:-} ]]; then
  s3 s3 cp "/backups/$NAME" "s3://$BACKUP_S3_BUCKET/db/$NAME" --only-show-errors
  echo "$(date -u +%FT%TZ) uploaded to s3://$BACKUP_S3_BUCKET/db/$NAME"
fi

find "$DIR" -name 'elucen-*.dump' -mtime +"$KEEP" -print -delete
