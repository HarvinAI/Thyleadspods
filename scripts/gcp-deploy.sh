#!/usr/bin/env bash
set -euo pipefail

BUCKET="${GCP_APP_BUCKET:-gs://thyleads-dashboard-app}"
PREFIX="app"
APP_DIR="${APP_DIR:-$HOME/app}"

EXCLUDE='(^|.*/)(node_modules|\.next|\.git|\.code-review-graph)/.*|(^|.*/)\.env.*|.*tsconfig\.tsbuildinfo$'

echo "Pulling $BUCKET/$PREFIX -> $APP_DIR (env files preserved) ..."
gcloud storage rsync -r -x "$EXCLUDE" "$BUCKET/$PREFIX" "$APP_DIR"

cd "$APP_DIR"
set -a; . ./.env; set +a
echo "Rebuilding ..."
sudo -E docker compose up -d --build

for i in $(seq 1 24); do
  st="$(sudo docker inspect -f '{{.State.Health.Status}}' employee-tracking-web 2>/dev/null || echo none)"
  [ "$st" = healthy ] && break
  sleep 5
done
echo "health: ${st:-unknown}"
curl -s -o /dev/null -w "local /api/health -> http %{http_code}\n" http://localhost:3000/api/health || true
