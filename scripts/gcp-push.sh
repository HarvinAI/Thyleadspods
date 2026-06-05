#!/usr/bin/env bash
set -euo pipefail

# Push the app source to a GCS bucket (the GCP analog of `git push`).
# Mirrors ONLY git-tracked files (HEAD), so anything in .gitignore — .env*,
# node_modules, build output, service-account keys — can never be uploaded.

BUCKET="${GCP_APP_BUCKET:-gs://thyleads-dashboard-app}"
PREFIX="app"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

cd "$REPO_ROOT"
echo "Staging git-tracked files (HEAD) ..."
git archive --format=tar HEAD | tar -x -C "$STAGE"

echo "Pushing -> $BUCKET/$PREFIX ..."
gcloud storage rsync -r --delete-unmatched-destination-objects "$STAGE" "$BUCKET/$PREFIX"
echo "Done. $(git rev-parse --short HEAD) mirrored to $BUCKET/$PREFIX"
