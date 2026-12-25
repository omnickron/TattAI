#!/usr/bin/env bash
# Daily backup of the database and the customer files (reference images, content) of every
# NEEDL instance on this server, keeps 14 days. Cron example (on the server):
#   15 3 * * * /opt/needl/deploy/backup.sh >> /var/log/needl-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
INSTANCES_DIR="${NEEDL_INSTANCES_DIR:-/opt/needl-instances}"
OUT=/var/backups/needl
mkdir -p "$OUT"

backup() { # label, env file, compose args...
  local label="$1" env="$2"; shift 2
  local user db
  user="$(sed -n 's/^POSTGRES_USER="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$env" | tail -n1)"
  db="$(sed -n 's/^POSTGRES_DB="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$env" | tail -n1)"
  NEEDL_ENV_FILE="$env" docker compose -f deploy/docker-compose.prod.yml "$@" --env-file "$env" \
    exec -T db pg_dump -U "${user:-needl}" -Fc "${db:-needl}" > "$OUT/$label-$(date +%F).dump"
  NEEDL_ENV_FILE="$env" docker compose -f deploy/docker-compose.prod.yml "$@" --env-file "$env" \
    exec -T app tar -czf - -C /data/media . > "$OUT/$label-media-$(date +%F).tar.gz"
}

# Main instance: needl-<date>.dump, needl-media-<date>.tar.gz; others: needl-<name>-...
backup needl "$(pwd)/.env"
for env in "$INSTANCES_DIR"/*/.env; do
  [ -f "$env" ] || continue
  name="$(basename "$(dirname "$env")")"
  backup "needl-$name" "$env" -p "needl-$name"
done
find "$OUT" \( -name '*.dump' -o -name '*.tar.gz' \) -mtime +14 -delete
