#!/usr/bin/env bash
# Creates a further NEEDL instance on this server (own domain, database, files and settings)
# and starts it. Run as root in the main instance's directory:
#   cd /opt/needl && bash deploy/new-instance.sh me
# Before: point the domain (A record) to this server and create the Google login client.
set -euo pipefail
cd "$(dirname "$0")/.."
INSTANCES_DIR="${NEEDL_INSTANCES_DIR:-/opt/needl-instances}"
name="${1:-}"
if ! [[ "$name" =~ ^[a-z][a-z0-9-]{1,20}$ ]] || [ "$name" = "main" ]; then
  echo "Bitte einen kurzen Namen angeben (klein, Buchstaben/Ziffern/-), z. B.:" >&2
  echo "  bash deploy/new-instance.sh me" >&2
  exit 1
fi
dir="$INSTANCES_DIR/$name"
if [ -f "$dir/.env" ]; then
  echo "Instanz $name gibt es schon ($dir/.env)." >&2
  exit 1
fi
install -m 700 -d "$dir"
TARGET="$dir/.env" INSTANCE_NAME="$name" bash deploy/make-env.sh
echo
echo "==> Starte alle Instanzen (inkl. $name)"
bash deploy/update.sh
