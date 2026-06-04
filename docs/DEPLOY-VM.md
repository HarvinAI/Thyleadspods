# Migrating prod off Vercel → a single long-running VM

> Why: the codebase assumes ONE long-running Node process (in-memory caches, `runOnce` dedup, `setInterval` background sync via `src/instrumentation.ts`). Vercel serverless breaks all three and adds cold-start + cross-cloud-Mongo latency (~4s TTFB). A VM makes the existing design correct. This is **Option A**.

Everything below the app boundary (`docker compose`, `Caddyfile`, `/api/health`, `instrumentation.ts`) is in the repo. The infra steps (VM, DNS, disabling Vercel) are yours to run.

---

## 0. What you need
- A VM (GCP Compute Engine `e2-standard-2`/`-4` is plenty to start — 2–4 vCPU, 8–16 GB). Co-locate it in the **same region/VPC as MongoDB** if Mongo stays self-hosted.
- The domain `portal-thyleads.com` (currently A-record → Vercel) — you'll repoint it.
- The repo + a valid `.env.local` on the VM.

## 1. VM + firewall (one time)
```bash
# Create the VM (GCP e2-standard-2/-4), then OPEN 80/443 + ssh in the firewall.
# GCP example (run on your machine with gcloud, or set the rule in the console):
gcloud compute firewall-rules create allow-web --allow tcp:80,tcp:443 --target-tags=web
gcloud compute instances add-tags YOUR_VM --tags=web
# (Port 3000 stays INTERNAL — only Caddy on the VM talks to it; do NOT open 3000 publicly.)

# on the VM (Debian/Ubuntu): Docker + Caddy
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-plugin git
sudo usermod -aG docker $USER && newgrp docker
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update && sudo apt-get install -y caddy
```

## 2. Code + env + verify Mongo is reachable FROM the VM (before building)
```bash
git clone https://github.com/iamakashsinghrajput/Thyleadspods.git app && cd app
# copy production .env.local onto the VM (scp / secret manager). Must contain:
#   MONGO_URI, SMARTLEAD_API_KEY, ANTHROPIC_API_KEY, SMTP_*, INBOX_WEBHOOK_SECRET,
#   NEXT_PUBLIC_GOOGLE_CLIENT_ID, NEXT_PUBLIC_APP_URL=https://www.portal-thyleads.com, INBOX_SYNC_ENABLED=true

# ⚠️ VERIFY Mongo connectivity from the VM BEFORE building (catches firewall/IP-allowlist issues early):
export $(grep -E '^MONGO_URI=' .env.local)
docker run --rm mongo:7 mongosh "$MONGO_URI" --quiet --eval 'db.runCommand({ping:1})'   # expect { ok: 1 }
# If this hangs/fails: add the VM's IP to the Mongo host's firewall / Atlas IP allowlist first.

# Export NEXT_PUBLIC_* so compose passes them as BUILD args (inlined into the client bundle → fixes the Google-OAuth crash):
export $(grep -E '^NEXT_PUBLIC_' .env.local | xargs)
```

## 3. Build + run → health check
```bash
docker compose up -d --build        # restart=unless-stopped + container healthcheck
docker compose ps                   # STATUS → "healthy" after ~45s
curl -s localhost:3000/api/health   # {"ok":true,"db":"up",...}
```
On boot, `src/instrumentation.ts` `register()` starts the inbox background sync **and** the scheduled-send processor — these now actually run (they never did on Vercel).

## 4. Caddy + verify HTTPS on a TEST subdomain FIRST (don't touch the apex yet)
Prove the cert + full HTTPS path works before risking the live domain. Point a throwaway record `vm.portal-thyleads.com` → VM IP, then:
```bash
sudo nano /etc/caddy/Caddyfile      # add a block:  vm.portal-thyleads.com { reverse_proxy 127.0.0.1:3000 }
sudo systemctl reload caddy
curl -sI https://vm.portal-thyleads.com/api/health   # 200 + valid LE cert, no warnings
```
Only once this is green do you proceed to the real cutover. (The repo `Caddyfile` already has the apex+www block ready for step 7.)

## 5. Confirm Google OAuth origins
The login uses `@react-oauth/google`. In **Google Cloud Console → APIs & Services → Credentials → your OAuth client**:
- **Authorized JavaScript origins** must include `https://www.portal-thyleads.com` and `https://portal-thyleads.com` (and temporarily `https://vm.portal-thyleads.com` if you test login there).
- Same hostnames, so usually no change is needed — **but confirm**, because if the bundle's `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is wrong/missing the button now hides gracefully (guarded), and a wrong origin silently fails sign-in.

## 6. DNS cutover (apex + www)
1. Lower TTL to 60s a day ahead.
2. Point **both** `portal-thyleads.com` (apex) and `www` A-records → the **VM's public IP**.
3. Activate the apex+www block in `/etc/caddy/Caddyfile` (the repo one) and `sudo systemctl reload caddy` — Caddy fetches the prod cert.

## 7. Stop Vercel deploying — but keep the project ALIVE as a fallback
- In Vercel → Project → Settings → **Git → Disconnect** (so a `git push` no longer redeploys serverless). **Do NOT delete the project yet** — keep it as an instant rollback if the VM has issues.
- Update the **Smartlead webhook** to `https://www.portal-thyleads.com/api/inbox/webhook/smartlead?secret=…` (same host, now served by the VM).

## 8. Verify the win
```bash
curl -o /dev/null -s -w "TTFB %{time_starttransfer}s total %{time_total}s\n" \
  "https://www.portal-thyleads.com/api/inbox?actor=akash@thyleads.com&folder=inbox"
```
Run it twice — the **second** call (warm instance) should be a few hundred ms vs ~4.15s before.

## 9. (Recommended) co-locate MongoDB
If Mongo is on a *different* cloud/region than the VM, you still pay cross-cloud latency. Either run Mongo on the same VM/VPC (uncomment the `mongo` service in `docker-compose.yml`, `MONGO_URI=mongodb://app:…@mongo:27017/thytrack`) **or** use Atlas in the VM's region. Biggest remaining win after cold starts are gone.

## 10. Monitor 1–2 days, THEN remove Vercel + future deploys
- Watch error rate / TTFB / the inbox for 1–2 days. If stable, **then** delete the Vercel project (or leave it disconnected).
- Future deploys (now to the VM, not Vercel):
```bash
cd app && git pull && docker compose up -d --build
```
`next.config.ts` serves HTML `no-cache` + static `immutable`, so a normal reload picks up each deploy.

---

### Notes
- **Client polling can be relaxed** after this: now that `setInterval` server-side sync actually runs, the front-end's ~5s multi-endpoint polling can be widened (e.g. 15–30s) — fewer hits on already-fast endpoints. (Optional follow-up.)
- **Scaling:** one VM (vertical) comfortably handles 10–50× current traffic. A load balancer is unnecessary until you genuinely outgrow a single box — and if you ever do, you'd first externalize the in-memory caches (Redis) and run the background workers as a single dedicated worker, not on every node.
- **Health:** `/api/health` pings Mongo; Caddy + the container healthcheck both use it.
