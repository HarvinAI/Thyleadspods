#!/bin/bash
# Startup script for the solr-harvest VM: Apache Solr for Harvest Search (docs/SOLR-SEARCH-PLAN.md).
# Idempotent; runs on every boot. Creates the "companies" core from Solr's built-in _default configset on the
# first start (the app only uses its dynamic field types, so no schema upload is needed).
# Solr listens on the VM's internal IP only (port 8983); a firewall rule limits it to the internal network.
# The data lives in /srv/solr, so the core survives container and VM restarts. It can always be rebuilt from
# MongoDB with "Reload all companies" on the Harvest Search page.
set -euo pipefail

DATA=/srv/solr
IMAGE=solr:9.7.0
HEAP="${SOLR_HEAP:-3g}"   # ~40% of RAM on an 8 GB VM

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
chown -R 8983:8983 "$DATA"   # the solr user inside the image

if ! docker ps -a --format '{{.Names}}' | grep -qx solr; then
  IP=$(curl -s -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/ip")
  docker run -d --name solr --restart unless-stopped \
    -p "$IP:8983:8983" -p 127.0.0.1:8983:8983 \
    -v "$DATA:/var/solr" \
    -e SOLR_HEAP="$HEAP" \
    "$IMAGE" solr-precreate companies
else
  docker start solr >/dev/null 2>&1 || true
fi
