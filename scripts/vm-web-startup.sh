#!/bin/bash
# Startup script for web Managed Instance Group VMs (Container-Optimized OS).
# Pulls the prebuilt image from Artifact Registry, loads runtime secrets from
# Secret Manager (via the instance's service account), and runs the web role.
# NOTE: COS has a read-only root fs, so DOCKER_CONFIG must point at a writable
# location (/var/run) for `docker login`.
set -e

REGION=asia-south1
PROJECT=thyleads-dashboard
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/thyleads-app/web:latest"
SECRET=thyleads-app-env

export DOCKER_CONFIG=/var/run/docker-cfg
mkdir -p "$DOCKER_CONFIG"

meta() { curl -s -H "Metadata-Flavor: Google" "http://metadata.google.internal/computeMetadata/v1/$1"; }
TOKEN="$(meta 'instance/service-accounts/default/token' | grep -o '"access_token":"[^"]*' | cut -d'"' -f4)"

# Authenticate Docker to Artifact Registry with the instance SA token.
echo "$TOKEN" | docker --config "$DOCKER_CONFIG" login -u oauth2accesstoken --password-stdin "https://${REGION}-docker.pkg.dev"

# Fetch the env secret (base64 in payload.data) into a writable file.
curl -s -H "Authorization: Bearer ${TOKEN}" \
  "https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets/${SECRET}/versions/latest:access" \
  | grep -o '"data": *"[^"]*"' | head -1 | cut -d'"' -f4 | base64 -d > /var/run/thyleads.env

docker rm -f web 2>/dev/null || true
docker --config "$DOCKER_CONFIG" pull "$IMAGE"
docker run -d --name web --restart always \
  -p 3000:3000 \
  --env-file /var/run/thyleads.env \
  -e NODE_ENV=production -e PORT=3000 -e HOSTNAME=0.0.0.0 -e APP_ROLE=web \
  "$IMAGE"
