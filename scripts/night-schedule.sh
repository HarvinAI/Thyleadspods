#!/usr/bin/env bash
# Turns the nightly server shutdown on or off (11:00 PM to 6:30 AM India time, every day).
#   scripts/night-schedule.sh setup    create or update the timers
#   scripts/night-schedule.sh pause    keep the servers on at night
#   scripts/night-schedule.sh resume   shut down at night again
#   scripts/night-schedule.sh status
# Don't deploy across 11:00 PM or before 6:40 AM. Incoming webhooks are kept overnight by infra/night-inbox.
set -euo pipefail
P=thyleads-dashboard; R=asia-south1; Z=asia-south1-a
SA="night-timers@$P.iam.gserviceaccount.com"
API="https://compute.googleapis.com/compute/v1/projects/$P"
MIG="$API/regions/$R/instanceGroupManagers/web-mig"
SCALER="$API/regions/$R/autoscalers"
WEB=3; WEB_MAX=6; CPU=0.85; COOL=300  # keep in step with the live autoscaler: the morning timer writes these back
scaler() { printf '{"name":"web-mig-smae","target":"%s","autoscalingPolicy":{"minNumReplicas":%s,"maxNumReplicas":%s,"coolDownPeriodSec":%s,"cpuUtilization":{"utilizationTarget":%s},"mode":"%s"}}' "$MIG" "$WEB" "$WEB_MAX" "$COOL" "$CPU" "$1"; }
G=(--project="$P" --location="$R" --quiet)

put() {
  local name="$1" cron="$2" method="$3" uri="$4" body="${5:-}" verb=create
  gcloud scheduler jobs describe "$name" "${G[@]}" >/dev/null 2>&1 && verb=update
  local a=(--schedule="$cron" --time-zone=Asia/Kolkata --uri="$uri" --http-method="$method" --attempt-deadline=300s --max-retry-attempts=3)
  [[ "$uri" == https://compute* ]] && a+=(--oauth-service-account-email="$SA")
  if [[ -n "$body" ]]; then
    a+=(--message-body="$body")
    if [[ $verb == create ]]; then a+=(--headers=Content-Type=application/json); else a+=(--update-headers=Content-Type=application/json); fi
  fi
  gcloud scheduler jobs $verb http "$name" "${G[@]}" "${a[@]}" >/dev/null 2>&1 && echo "ok $name" || { echo "FAILED $name"; return 1; }
}

each() { gcloud scheduler jobs list "${G[@]}" --format="value(name.basename())" 2>/dev/null | grep '^night-' | grep -v '^night-deliver$'; }

case "${1:-}" in
  setup)
    put night-deliver "*/5 6-22 * * *" POST "https://night-inbox-124505732717.$R.run.app/_replay"
    for v in mongo-thyleads mongo-thyleads-2 mongo-harvest; do
      put "night-start-$v" "15,25,35,45,55 6 * * *" POST "$API/zones/$Z/instances/$v/start"
      put "night-stop-$v" "10,15 23 * * *" POST "$API/zones/$Z/instances/$v/stop"
    done
    put night-start-app-thyleads "20,30,40,50 6 * * *" POST "$API/zones/$Z/instances/app-thyleads/start"
    put night-stop-app-thyleads "0,5 23 * * *" POST "$API/zones/$Z/instances/app-thyleads/stop"
    put night-start-web "20,22 6 * * *" POST "$MIG/resize?size=$WEB"
    put night-start-web-scaling "25,35 6 * * *" PUT "$SCALER" "$(scaler ON)"
    put night-stop-web-scaling "0,1 23 * * *" PUT "$SCALER" "$(scaler OFF)"
    put night-stop-web "3,6 23 * * *" POST "$MIG/resize?size=0" ;;
  pause) each | grep -- '-stop-' | while read -r j; do gcloud scheduler jobs pause "$j" "${G[@]}" >/dev/null 2>&1 && echo "paused $j"; done ;;
  resume) each | grep -- '-stop-' | while read -r j; do gcloud scheduler jobs resume "$j" "${G[@]}" >/dev/null 2>&1 && echo "resumed $j"; done ;;
  status) gcloud scheduler jobs list "${G[@]}" --format="table(name.basename(),schedule,timeZone,state,lastAttemptTime,status.code)" 2>/dev/null ;;
  *) echo "Usage: $0 setup | pause | resume | status" >&2; exit 2 ;;
esac
