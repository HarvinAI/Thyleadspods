#!/bin/bash
# Startup script for the Harvin Search VM (Container-Optimized OS). Same image as web, run as the search
# service (search.cjs). Index files live on the stateful partition so they survive reboots and image updates;
# they can always be rebuilt from MongoDB with "Re-index all". Env comes from the thyleads-app-env secret
# (HARVEST_MONGO_URI, MONGO_URI, SEARCH_TOKEN).
set -e

REGION=asia-south1
PROJECT=thyleads-dashboard
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/thyleads-app/web:latest"
SECRET=thyleads-app-env
DATA=/mnt/stateful_partition/search-data

export DOCKER_CONFIG=/var/run/docker-cfg
mkdir -p "$DOCKER_CONFIG" "$DATA"
chown 1001:1001 "$DATA"

meta() { curl -s -H "Metadata-Flavor: Google" "http://metadata.google.internal/computeMetadata/v1/$1"; }
TOKEN="$(meta 'instance/service-accounts/default/token' | grep -o '"access_token":"[^"]*' | cut -d'"' -f4)"

echo "$TOKEN" | docker --config "$DOCKER_CONFIG" login -u oauth2accesstoken --password-stdin "https://${REGION}-docker.pkg.dev"

curl -s -H "Authorization: Bearer ${TOKEN}" \
  "https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets/${SECRET}/versions/latest:access" \
  | grep -o '"data": *"[^"]*"' | head -1 | cut -d'"' -f4 | base64 -d > /var/run/thyleads.env

docker rm -f search 2>/dev/null || true
docker --config "$DOCKER_CONFIG" pull "$IMAGE"
docker run -d --name search --restart always \
  -p 8790:8790 \
  -v "$DATA":/search-data \
  --env-file /var/run/thyleads.env \
  --log-opt max-size=20m --log-opt max-file=3 \
  -e NODE_ENV=production -e APP_ROLE=search \
  -e SEARCH_HOST=0.0.0.0 -e SEARCH_PORT=8790 -e SEARCH_DATA_DIR=/search-data -e SEARCH_SHARDS=8 -e SEARCH_WORKERS=4 -e SEARCH_LOAD_PAUSE_MS=2000 \
  "$IMAGE" node --disable-warning=ExperimentalWarning search.cjs
