#!/usr/bin/env bash
# Shows or hides the "pages may load slowly" notice for every user.
#   scripts/deploy-notice.sh on [minutes] [update|maintenance|fix]
#   scripts/deploy-notice.sh off
# Runs inside the worker's container, so no password or key leaves the server.
set -euo pipefail
MODE="${1:-}"; MINUTES="${2:-30}"; REASON="${3:-update}"
[[ "$MODE" == "on" || "$MODE" == "off" ]] || { echo "Usage: $0 on [minutes] [update|maintenance|fix] | off" >&2; exit 2; }
[[ "$MINUTES" =~ ^[0-9]+$ ]] || { echo "Minutes must be a number." >&2; exit 2; }
[[ "$REASON" =~ ^(update|maintenance|fix)$ ]] || { echo "Reason must be update, maintenance or fix." >&2; exit 2; }
ON=false; [[ "$MODE" == "on" ]] && ON=true
JS='const c=require("crypto");const k=c.createHash("sha256").update("deploy-notice:"+process.env.MONGO_URI).digest("hex");const [on,minutes,reason]=process.argv.slice(2);fetch("http://127.0.0.1:3000/dashboard/api/system-notice",{method:"POST",headers:{"Content-Type":"application/json","x-deploy-key":k},body:JSON.stringify({on:on==="true",minutes:Number(minutes),reason})}).then(async r=>{console.log(r.status,await r.text());process.exit(r.ok?0:1)}).catch(e=>{console.error(e.message);process.exit(1)})'
printf '%s' "$JS" | gcloud compute ssh app-thyleads --zone=asia-south1-a --project=thyleads-dashboard --quiet \
  --command="sudo docker exec -i web node - $ON $MINUTES $REASON"
