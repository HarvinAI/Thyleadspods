#!/bin/bash
# Keeps the Mongo tunnel up.
#
# A plain `gcloud compute ssh -L` dies when the laptop sleeps and takes the dev server with
# it — the server then fails every request with ECONNREFUSED 127.0.0.1:27017 and eventually
# stops. This reconnects instead, and the SSH keepalives notice a dead link in ~30s rather
# than hanging on a half-open socket.
while true; do
  gcloud compute ssh mongo-thyleads \
    --zone=asia-south1-a --project=thyleads-dashboard --tunnel-through-iap \
    -- -N -L 27017:localhost:27017 \
       -o ServerAliveInterval=15 -o ServerAliveCountMax=2 -o ExitOnForwardFailure=yes
  echo "[$(date +%H:%M:%S)] tunnel dropped — reconnecting in 5s"
  sleep 5
done
