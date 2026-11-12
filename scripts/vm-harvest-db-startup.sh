#!/bin/bash
# Startup script for the mongo-harvest VM: a standalone MongoDB used only by Data Harvest.
# Idempotent; runs on every boot. Password comes from Secret Manager (harvest-mongo-password).
set -euo pipefail

PROJECT=thyleads-dashboard
SECRET=harvest-mongo-password
DATA=/srv/mongo-harvest

if ! command -v docker >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y docker.io
  systemctl enable --now docker
fi

mkdir -p /etc/docker
WANT='{"log-driver":"json-file","log-opts":{"max-size":"50m","max-file":"3"}}'
if [ "$(cat /etc/docker/daemon.json 2>/dev/null)" != "$WANT" ]; then
  echo "$WANT" > /etc/docker/daemon.json
  systemctl restart docker
fi

journalctl --vacuum-size=200M >/dev/null 2>&1 || true
mkdir -p "$DATA"

if ! docker ps -a --format '{{.Names}}' | grep -qx mongo; then
  MD=http://metadata.google.internal/computeMetadata/v1
  TOKEN=$(curl -s -H 'Metadata-Flavor: Google' "$MD/instance/service-accounts/default/token" | python3 -c 'import json,sys;print(json.load(sys.stdin)["access_token"])')
  PW=$(curl -s -H "Authorization: Bearer $TOKEN" "https://secretmanager.googleapis.com/v1/projects/$PROJECT/secrets/$SECRET/versions/latest:access" | python3 -c 'import json,sys,base64;print(base64.b64decode(json.load(sys.stdin)["payload"]["data"]).decode())')
  IP=$(curl -s -H 'Metadata-Flavor: Google' "$MD/instance/network-interfaces/0/ip")
  docker run -d --name mongo --restart unless-stopped \
    -p "$IP:27017:27017" -p 127.0.0.1:27017:27017 \
    -v "$DATA:/data/db" \
    -e MONGO_INITDB_ROOT_USERNAME=harvest -e MONGO_INITDB_ROOT_PASSWORD="$PW" \
    mongo:7 --wiredTigerCacheSizeGB 1 --quiet
else
  docker start mongo >/dev/null 2>&1 || true
fi
