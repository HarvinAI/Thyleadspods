#!/bin/bash
# Run the app locally to test Harvest Search against a LOCAL Solr and the harvest MongoDB through an SSH tunnel.
#   ./scripts/dev-harvest-search.sh            (tunnel on 127.0.0.1:27018, Solr on localhost:8983)
#   MONGO_TUNNEL=127.0.0.1:27019 ./scripts/dev-harvest-search.sh
# APP_ROLE=web: no background workers (harvest, finders, inbox sync, ...) start locally, so nothing spends
# Blitz records or touches live jobs. SOLR_SYNC=off for the same reason. Shell variables override .env.local.
set -euo pipefail
cd "$(dirname "$0")/.."

TUNNEL="${MONGO_TUNNEL:-127.0.0.1:27018}"
if ! nc -z -G 3 "${TUNNEL%:*}" "${TUNNEL#*:}" 2>/dev/null; then
  echo "No SSH tunnel on $TUNNEL. Open it first (the same one you use for the harvest DB)." >&2
  exit 1
fi
if ! curl -sf "http://localhost:8983/solr/companies/admin/ping?wt=json" >/dev/null; then
  echo "Local Solr isn't running. Start it:" >&2
  echo "  /opt/homebrew/opt/solr/bin/solr start --user-managed --solr-home /opt/homebrew/var/lib/solr -m 3g" >&2
  exit 1
fi

# HARVEST_MONGO_URI from .env.local with its host swapped for the tunnel (the password is never printed).
HARVEST_MONGO_URI="$(TUNNEL="$TUNNEL" node -e '
  const fs = require("fs");
  const line = fs.readFileSync(".env.local", "utf8").split("\n").find((l) => l.startsWith("HARVEST_MONGO_URI="));
  if (!line) { console.error("HARVEST_MONGO_URI not in .env.local"); process.exit(1); }
  const u = new URL(line.slice(18).trim().replace(/^["\x27]|["\x27]$/g, ""));
  u.host = process.env.TUNNEL; u.searchParams.set("directConnection", "true"); u.searchParams.delete("replicaSet");
  process.stdout.write(u.toString());
')"
export HARVEST_MONGO_URI
export APP_ROLE=web SOLR_SYNC=off SOLR_URL=http://localhost:8983/solr BLITZ_HARVEST=off TECH_FINDER=off CORP_LINKS=off WORKFORCE_FINDER=off
echo "Harvest DB via $TUNNEL · Solr http://localhost:8983/solr · no background workers"
exec npx next dev
