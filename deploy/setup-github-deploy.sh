#!/usr/bin/env bash
# One-time, on the server: creates a key that GitHub uses to update the app after every
# merge. The key may ONLY run deploy/update.sh (forced command) – no shell, no forwarding.
#   cd /opt/needl && bash deploy/setup-github-deploy.sh
# Then copy the printed values into GitHub (see docs/deploy-automatisch.md).
set -euo pipefail
cd "$(dirname "$0")/.."
APP_DIR="$(pwd)"
KEY="$HOME/.ssh/needl_github_deploy"

install -m 700 -d "$HOME/.ssh"
if [ ! -f "$KEY" ]; then
  ssh-keygen -t ed25519 -N "" -C "needl-github-deploy" -f "$KEY" >/dev/null
fi

LINE="command=\"cd $APP_DIR && bash deploy/update.sh\",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty $(cat "$KEY.pub")"
touch "$HOME/.ssh/authorized_keys"
chmod 600 "$HOME/.ssh/authorized_keys"
if ! grep -qF "$(cat "$KEY.pub")" "$HOME/.ssh/authorized_keys"; then
  echo "$LINE" >> "$HOME/.ssh/authorized_keys"
fi

HOST_IP="$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
PORT="$(sshd -T 2>/dev/null | awk '/^port /{print $2; exit}')"
PORT="${PORT:-22}"

echo
echo "================  Werte für GitHub  ================"
echo "Variable  DEPLOY_ENABLED   = true"
echo "Secret    DEPLOY_HOST      = $HOST_IP"
echo "Secret    DEPLOY_USER      = $(whoami)"
echo "Secret    DEPLOY_PORT      = $PORT"
echo
echo "Secret    DEPLOY_KNOWN_HOSTS (alle Zeilen zwischen den Strichen):"
echo "----------------------------------------------------"
ssh-keyscan -p "$PORT" -t ed25519,ecdsa,rsa "$HOST_IP" 2>/dev/null
echo "----------------------------------------------------"
echo
echo "Secret    DEPLOY_SSH_KEY (alle Zeilen inkl. BEGIN/END):"
echo "----------------------------------------------------"
cat "$KEY"
echo "----------------------------------------------------"
echo
echo "Danach diesen privaten Schlüssel auf dem Server löschen:  rm $KEY"
echo "(GitHub hat dann die einzige Kopie; der Zugang bleibt über authorized_keys bestehen.)"
