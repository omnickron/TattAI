#!/usr/bin/env bash
# Start or update NEEDL: fetch the latest code, build once, run the migrations and restart
# every instance on this server, then the shared Caddy.
#   Main instance:     .env in this directory (compose project as before, data unchanged)
#   Further instances: /opt/needl-instances/<name>/.env (see deploy/new-instance.sh)
set -euo pipefail
cd "$(dirname "$0")/.."
INSTANCES_DIR="${NEEDL_INSTANCES_DIR:-/opt/needl-instances}"
COMPOSE=(docker compose -f deploy/docker-compose.prod.yml)

# Fetch the new code, then continue with the NEW version of this script
if [ -z "${NEEDL_UPDATED:-}" ]; then
  git pull --ff-only
  NEEDL_UPDATED=1 exec bash "$0" "$@"
fi
docker network create needl-proxy >/dev/null 2>&1 || true

# Main instance: builds the images; --remove-orphans also removes the former built-in Caddy
main_project="$("${COMPOSE[@]}" --env-file .env config | sed -n 's/^name: //p' | head -n1)"
"${COMPOSE[@]}" --env-file .env up -d --build --remove-orphans

for env in "$INSTANCES_DIR"/*/.env; do
  [ -f "$env" ] || continue
  name="$(basename "$(dirname "$env")")"
  echo "==> Instanz $name"
  NEEDL_ENV_FILE="$env" "${COMPOSE[@]}" -p "needl-$name" --env-file "$env" \
    up -d --no-build --remove-orphans
done

# Shared reverse proxy: keeps the certificates of the former built-in Caddy
bash deploy/render-caddy.sh
export CADDY_DATA_VOLUME="${main_project}_caddy-data"
docker volume create "$CADDY_DATA_VOLUME" >/dev/null
docker compose -f deploy/docker-compose.proxy.yml -p needl-proxy up -d
docker compose -f deploy/docker-compose.proxy.yml -p needl-proxy exec -T caddy \
  caddy reload --config /etc/caddy/Caddyfile >/dev/null

docker image prune -f >/dev/null
"${COMPOSE[@]}" --env-file .env ps
docker compose -f deploy/docker-compose.proxy.yml -p needl-proxy ps
