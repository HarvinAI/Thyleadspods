#!/bin/bash
# Startup script for the mongo-harvest VM: the MongoDB used by Data Harvest, plus Apache Solr, the search
# index of master_companies used by Harvest Search (src/lib/search/solr.ts, kept in sync by solr-sync.ts).
# Idempotent; runs on every boot. The root password (user "harvest") comes from Secret Manager
# (harvest-mongo-password). The replica set's keyfile (required because auth is on) is derived from that
# password (SHA-512), so it needs no secret of its own and is exactly as secret as the root password.
#
# Mongo runs as a single-member replica set (rs0) so it keeps an oplog; change streams (live sync to the
# search index) need that. The member is registered as <internal IP>:27017, so that IP is reserved
# (mongo-harvest-internal). Clients on the internal network can add replicaSet=rs0 to the URI; clients
# reaching it through an SSH tunnel must use directConnection=true.
#
# Each container is recreated only when its CFG changes (stored as a container label). It is stopped with a
# long timeout first so it shuts down cleanly. The data in $DATA and $SOLR_DATA is never touched.
#
# Memory on e2-highmem-4 (32 GB): Mongo cache 4 GB (~5 GB process), Solr heap 6 GB (~7 GB process), the rest
# is page cache for both indexes. Solr listens on the internal IP and localhost only (port 8983, no auth);
# only the internal network can reach it (firewall default-allow-internal). The app sets
# SOLR_URL=http://<internal IP>:8983/solr. The index can always be rebuilt from MongoDB ("Reload all").
set -euo pipefail

PROJECT=thyleads-dashboard
SECRET=harvest-mongo-password
DATA=/srv/mongo-harvest
KEYFILE=/srv/mongo-keyfile
CACHE_GB=4      # WiredTiger cache
OPLOG_MB=5120   # oplog size, only applied when the oplog is first created
CFG="rs0-cache${CACHE_GB}-oplog${OPLOG_MB}-v3"
SOLR_DATA=/srv/solr
SOLR_IMAGE=solr:9.7.0
SOLR_HEAP=6g
SOLR_CFG="${SOLR_IMAGE}-heap${SOLR_HEAP}-v1"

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

MD=http://metadata.google.internal/computeMetadata/v1
TOKEN=$(curl -s -H 'Metadata-Flavor: Google' "$MD/instance/service-accounts/default/token" | python3 -c 'import json,sys;print(json.load(sys.stdin)["access_token"])')
secret() {
  curl -s -H "Authorization: Bearer $TOKEN" "https://secretmanager.googleapis.com/v1/projects/$PROJECT/secrets/$1/versions/latest:access" \
    | python3 -c 'import json,sys,base64;print(base64.b64decode(json.load(sys.stdin)["payload"]["data"]).decode())'
}
IP=$(curl -s -H 'Metadata-Flavor: Google' "$MD/instance/network-interfaces/0/ip")

PW=$(secret "$SECRET")
[ -n "$PW" ] || { echo "harvest: password secret is empty"; exit 1; }

# Keyfile: 128 hex characters derived from the password; rewritten on every boot (same content each time).
( umask 077; printf '%s' "harvest-rs0-keyfile:$PW" | sha512sum | cut -d' ' -f1 > "$KEYFILE.tmp" )
mv "$KEYFILE.tmp" "$KEYFILE"
chown 999:999 "$KEYFILE"   # the mongodb user inside the image
chmod 400 "$KEYFILE"

CURRENT=$(docker inspect -f '{{index .Config.Labels "harvest.cfg"}}' mongo 2>/dev/null) || CURRENT=none
if [ "$CURRENT" != "$CFG" ]; then
  echo "harvest: mongo config '$CURRENT' -> '$CFG', recreating the container"
  if docker ps -a --format '{{.Names}}' | grep -qx mongo; then
    docker stop -t 120 mongo >/dev/null || true
    docker rm mongo >/dev/null
  fi
  docker run -d --name mongo --restart unless-stopped --network host \
    --label "harvest.cfg=$CFG" \
    -v "$DATA:/data/db" -v "$KEYFILE:/etc/mongo-keyfile:ro" \
    -e MONGO_INITDB_ROOT_USERNAME=harvest -e MONGO_INITDB_ROOT_PASSWORD="$PW" \
    mongo:7 --replSet rs0 --keyFile /etc/mongo-keyfile --bind_ip "127.0.0.1,$IP" \
    --wiredTigerCacheSizeGB "$CACHE_GB" --oplogSize "$OPLOG_MB" --quiet >/dev/null
else
  docker start mongo >/dev/null 2>&1 || true
fi

# Solr: started before the Mongo checks below, so a Mongo problem never keeps search down (and vice versa).
# solr-precreate creates the "companies" core from the _default configset on the first start only; the app
# adds its own field type (text_en_min) through the schema API.
mkdir -p "$SOLR_DATA"
chown 8983:8983 "$SOLR_DATA"   # the solr user inside the image
SCURRENT=$(docker inspect -f '{{index .Config.Labels "harvest.cfg"}}' solr 2>/dev/null) || SCURRENT=none
if [ "$SCURRENT" != "$SOLR_CFG" ]; then
  echo "harvest: solr config '$SCURRENT' -> '$SOLR_CFG', recreating the container"
  if docker ps -a --format '{{.Names}}' | grep -qx solr; then
    docker stop -t 60 solr >/dev/null || true
    docker rm solr >/dev/null
  fi
  docker run -d --name solr --restart unless-stopped \
    --label "harvest.cfg=$SOLR_CFG" \
    -p "$IP:8983:8983" -p 127.0.0.1:8983:8983 \
    -v "$SOLR_DATA:/var/solr" \
    -e SOLR_HEAP="$SOLR_HEAP" \
    "$SOLR_IMAGE" solr-precreate companies >/dev/null || echo "harvest: solr failed to start"
else
  docker start solr >/dev/null 2>&1 || true
fi

UP=0
for _ in $(seq 1 90); do
  if docker exec mongo mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1; then UP=1; break; fi
  sleep 2
done
[ "$UP" = 1 ] || { echo "harvest: mongo did not answer within 3 minutes"; docker logs --tail 30 mongo || true; exit 1; }

# Initiate the replica set once; later boots only report its state.
docker exec -e IP="$IP" mongo mongosh --quiet -u harvest -p "$PW" --authenticationDatabase admin --eval '
  let s;
  try { s = rs.status(); }
  catch (e) {
    if (e.codeName !== "NotYetInitialized") throw e;
    printjson(rs.initiate({ _id: "rs0", members: [{ _id: 0, host: process.env.IP + ":27017" }] }));
    for (let i = 0; i < 30; i++) { sleep(1000); try { s = rs.status(); if (s.myState === 1) break; } catch (_) {} }
  }
  print("harvest: replica set " + (s ? s.set + ", state " + s.myState + " (1 = primary), member " + s.members[0].name : "not ready yet"));
'

for _ in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:8983/solr/companies/admin/ping?wt=json" >/dev/null 2>&1; then
    echo "harvest: solr ready, companies core has $(curl -s 'http://127.0.0.1:8983/solr/companies/select?q=*:*&rows=0&wt=json' | python3 -c 'import json,sys;print(json.load(sys.stdin)["response"]["numFound"])' 2>/dev/null || echo '?') documents"
    exit 0
  fi
  sleep 3
done
echo "harvest: solr did not answer within 3 minutes"
docker logs --tail 30 solr 2>&1 || true
