# ThyLeads Portal — Design & Architecture

> **Status (2026-06-05): LIVE on a horizontally-scaled, self-hosted GCP stack.**
> Production runs behind a **GCP External HTTPS Load Balancer** in front of an **autoscaling group of web instances**, a **single background worker**, a **shared Redis cache**, and a **3-member MongoDB replica set** — all in the user's own GCP project `thyleads-dashboard` (region `asia-south1`).
>
> History: was on Vercel serverless → migrated to a single GCP VM → then scaled horizontally (LB + MIG + Redis + replica set). The earlier single-VM phases are kept only as context in git history; this document describes the **current** topology.

> Domain: **portal-thyleads.com** + **www.portal-thyleads.com** · Stack: **Next.js 16 (App Router) · React 19 · TypeScript · Tailwind v4 · MongoDB (Mongoose) · Redis (ioredis)** · Runtime: long-running Node (Docker) on Container-Optimized OS / Ubuntu VMs.

This document traces a request from the URL the user types all the way to the rendered page, then describes the runtime topology, the web/worker split, caching, the data layer, cross-cutting flows, and the deploy pipeline.

---

## 1. Request lifecycle (URL → pixels)

1. **DNS** — `portal-thyleads.com` (apex) and `www` both resolve to the load balancer's anycast IP **`8.233.86.209`** (Hostinger A-record on the apex; `www` is a CNAME → apex). This is the only public IP; servers are added/removed *behind* it without DNS changes.
2. **GCP External HTTPS Load Balancer** terminates TLS with a **Google-managed certificate** (auto-renewing) and routes by URL:
   - `/api/inbox/webhook/*` → **worker backend** (so all Smartlead webhook traffic lands on the one worker).
   - everything else → **web backend** (the autoscaling group).
   - HTTP `:80` → 301 redirect to HTTPS.
3. **Web instance** (one of N in the Managed Instance Group) receives the request on `:3000`, runs the Next.js Node server, reads from **Redis** (shared cache) and **MongoDB** (replica set), and returns HTML/JSON.
4. **Browser** renders; client-side React (`src/app`, `src/components`) hydrates and drives subsequent `fetch` calls to the same `/api/*` routes through the LB.

```
                      ┌──────────────────────── GCP project: thyleads-dashboard (asia-south1) ───────────────────────┐
  user ──HTTPS──►  DNS ──►  LB 8.233.86.209  ──►  ┌─ web backend ─────────────────┐                                    │
  portal-thyleads.com     (managed cert,          │  Managed Instance Group         │   reads/writes                   │
                           URL map)               │  "web-mig" (autoscale 2→6)      │ ───────────┐                     │
                              │                   │  COS VMs, APP_ROLE=web          │            │                     │
                              │                   │  pull image ← Artifact Registry │            ▼                     │
                              │                   │  secrets ← Secret Manager       │     ┌──────────────┐  ┌─────────┐│
                              │                   └─────────────────────────────────┘     │   Redis      │  │ MongoDB  ││
                              │                                                           │  (shared L2) │  │ replica  ││
                              │   /api/inbox/webhook/*                                     │ 10.160.0.2   │  │ set rs0  ││
                              └──────────────►  ┌─ worker backend ──────────────┐  ───────►│  :6379       │  │ PRIM .2  ││
                                                │  VM "app-thyleads"             │         └──────────────┘  │ SEC  .6  ││
   Smartlead ──webhook──────────────────────►  │  APP_ROLE=worker               │ ───────────────────────► │ ARB  .3  ││
                                                │  • background inbox sync       │                           └─────────┘│
                                                │  • scheduled-send processor    │   (Redis container + the Mongo arbiter │
                                                │  • Mongo ARBITER (co-located)  │    are co-located on the data/worker   │
                                                └────────────────────────────────┘    VMs to save cost)                  │
                                                                                                                         ┘
```

---

## 2. Runtime topology (GCP)

| Component | Resource | Detail |
|---|---|---|
| **Load balancer** | `thyleads-lb` (url-map) + `thyleads-https-proxy` + global forwarding rules | Static IP `8.233.86.209`. Managed cert `thyleads-cert` (auto-renews). Path matcher: webhook → worker, default → web. HTTP→HTTPS redirect (`thyleads-redirect`). |
| **Web tier** | Regional MIG **`web-mig`** | Container-Optimized OS, template `web-tmpl-v2`, autoscale **2→6** @ 60% CPU. Each VM runs the prebuilt image as **`APP_ROLE=web`** (stateless). Backend `web-backend`, health check `web-hc` → `/api/health:3000`. |
| **Worker** | VM **`app-thyleads`** (`10.160.0.3`) | Runs the image as **`APP_ROLE=worker`** — the only instance running background jobs + receiving the Smartlead webhook. Also hosts the Mongo **arbiter** container. Backend `worker-backend`. |
| **Shared cache** | **Redis** container on `mongo-thyleads` | Internal-only `10.160.0.2:6379` (requirepass, `maxmemory 512mb allkeys-lru`). L2 of the cache; best-effort (app degrades to memory/DB if down). |
| **Database** | **MongoDB replica set `rs0`** | PRIMARY `mongo-thyleads` `10.160.0.2` (e2-standard-2) · SECONDARY `mongo-thyleads-2` `10.160.0.6` (read replica) · ARBITER `10.160.0.3` (on the worker VM → automatic failover). keyFile internal auth, cluster write concern `{w:1}`. |
| **Image registry** | Artifact Registry `asia-south1-docker.pkg.dev/thyleads-dashboard/thyleads-app/web` | Web + worker run the same image; role is set by the `APP_ROLE` env. |
| **Secrets** | Secret Manager `thyleads-app-env` | Runtime env (MONGO_URI, REDIS_URL, SMARTLEAD/ANTHROPIC/SMTP keys, INBOX_WEBHOOK_SECRET…). Web instances fetch it at boot via their SA; the worker keeps it in `~/app/.env.local`. |
| **Network** | default VPC, subnet `10.160.0.0/20` | `default-allow-internal` lets web↔Redis↔Mongo talk; `allow-lb-health` opens `:3000` to the GCP health-check ranges (`130.211.0.0/22`, `35.191.0.0/16`). |

---

## 3. The web / worker split (`APP_ROLE`)

This is what makes horizontal scaling safe for a codebase that assumes **single-process** background work.

- `src/instrumentation.ts` `register()` starts the background workers (`inbox-background-sync`, `scheduled-send`) **only when `APP_ROLE=worker`** (the default when unset). Web instances (`APP_ROLE=web`) skip them.
- `src/app/api/inbox/route.ts` skips its per-request Smartlead category sweep when `APP_ROLE=web`.

Without this, N web replicas would each run the Smartlead background sync → N× the API calls → instant rate-limit, plus duplicate scheduled-email sends. With it, the worker is the **only** place that polls Smartlead at volume; web instances are stateless and just read Mongo/Redis.

---

## 4. Caching & read path (DB-first)

The golden rule: **a browser-facing route must never block on a live external call.** Reads come from Mongo (and Redis); external syncs happen in the background.

- **`src/lib/server-cache.ts` `wrap(key, ttl, loader)`** — two-tier: **L1** short per-instance memory (≤8s) + **L2 shared Redis** (`sc:*`). The expensive inbox aggregations (client/campaign facets, folder counts, category facets) therefore compute ~once per TTL **across the whole fleet**. Best-effort: if `REDIS_URL` is unset or Redis is unreachable, `getRedis()` returns null and it falls back to memory/DB. **Cached values must be plain JSON** (no `Map`/`Set` — those are rebuilt locally from the cached arrays; caching a `Map` once caused every `/api/inbox` to 500).
- **`src/lib/smartlead.ts`** — DB-backed (`SmartleadCache` model) + in-memory stale-while-revalidate layer. Every Smartlead live call is **fail-fast**: on an active rate-limit cooldown it throws immediately instead of sleeping, so no request can hang on Smartlead. The per-instance rate limiter needs no sharing because only the worker calls Smartlead.
- **`src/lib/use-cached-fetch.ts`** + the inbox pages' module caches — client-side SWR: paint cached data instantly, revalidate silently.
- **`src/lib/mongodb.ts`** — tuned pool (`minPoolSize`/`maxPoolSize`, compression); RS-aware connection string.

---

## 5. Data layer — MongoDB replica set

- **Topology:** 3 voting members — PRIMARY + SECONDARY (data-bearing) + ARBITER (votes only). This gives **automatic failover** (a 2-member set can't elect a new primary). The SECONDARY is a full read replica.
- **Connection:** `MONGO_URI=mongodb://app:…@10.160.0.2:27017,10.160.0.6:27017/thytrack?replicaSet=rs0&authSource=thytrack&readPreference=primaryPreferred`. `primaryPreferred` keeps reads on the primary (no read-after-write staleness) while allowing failover. Switch to `secondaryPreferred` for true read fan-out only after auditing read-after-write paths — and note most heavy reads are already served from Redis.
- **Internal auth:** shared keyFile (`/etc/mongo/keyfile`, mode 400, uid 999) on every member; user auth (`app`/`admin`) unchanged from the standalone era.
- **Models:** `src/lib/models/*` (InboxThread, InboxMessage, Project, User, ScheduledSend, Notification, SmartleadCache, ProjectAccount, …). `InboxThread` carries compound indexes for the inbox folder/sort queries.

---

## 6. Application layers

- **`src/app`** — App Router pages + `/api/*` route handlers (the backend). Master inbox `src/app/inbox`, client portal `src/components/client-portal.tsx` + portal API under `/api/portal/*`, dashboard at `/`, client workspace `/client/[id]`.
- **`src/lib`** — server libraries: `mongodb.ts`, `redis.ts`, `server-cache.ts`, `smartlead.ts`, `inbox-sync.ts` / `inbox-background-sync.ts`, `scheduled-send.ts`, `category-queue.ts`, `sanitize-email-html.ts`, auth/seed/approval helpers, client/data contexts.
- **`src/components`** — React UI; heavy panels are `React.memo`'d with stable props; large tables are virtualized.
- **Auth** — Google sign-in via `@react-oauth/google` (`NEXT_PUBLIC_GOOGLE_CLIENT_ID`, OAuth client in `thyleads-dashboard`); server verifies the credential against Google `tokeninfo` (`/api/auth/google`) and restricts to `@thyleads.com`. Calendar OAuth uses `GOOGLE_CLIENT_SECRET` (Calendar API enabled in the project).

---

## 7. Cross-cutting flows

- **Inbox sync (worker only):** `register()` → `inbox-background-sync` polls Smartlead on a timer, writes threads/messages to Mongo. Web instances read those from Mongo; they never poll Smartlead.
- **Smartlead webhook (→ worker):** the LB routes `/api/inbox/webhook/smartlead` to the worker. On a reply event it persists the inline reply + runs `syncThreadMessages`; on a category event it updates the thread category. This is the **real-time** path (categories + replies arrive without polling). Webhook URL is unchanged through the migrations (same host).
- **Scheduled send (worker only):** the `scheduled-send` processor (started in `register()`) sends due `ScheduledSend` records; web instances only create the records via the API.
- **Client portal inbox** shows **replies only** (`InboxConversation repliesOnly`), while the internal master inbox shows the full sent+reply sequence. Inline email images using the `cid:` scheme are stripped (`sanitize-email-html.ts`).

---

## 8. Deploy pipeline (no GitHub in the path)

Production deploys via GCP, not GitHub (GitHub is an optional off-site mirror).

```
local code ──► Cloud Storage bucket (scripts/gcp-push.sh, git-tracked files only)
           ──► build image (Cloud Build cloudbuild.yaml, or docker build on a VM)
           ──► Artifact Registry  web:latest + web:<sha>
           ──► web:  gcloud compute instance-groups managed recreate-instances web-mig … (one at a time = zero-downtime)
               worker: re-run the container with APP_ROLE=worker on app-thyleads
```

- Web instances pull `web:latest` + the latest Secret Manager version **at boot**, so a rolling **recreate** picks up new code *and* new env.
- `GCP-PUSH-COMMANDS.txt` documents the bucket push commands; `scripts/vm-web-startup.sh` is the MIG startup script (COS: `DOCKER_CONFIG` points at writable `/var/run` since the root fs is read-only).

---

## 9. Scaling characteristics

- **Horizontal:** add web capacity by raising the MIG max (autoscales on CPU) — no DNS or code change. The web/worker split keeps Smartlead load constant regardless of web count.
- **Shared state:** caches in Redis (shared) + Mongo (replica set). No sticky sessions — web instances are stateless.
- **Failure modes:** a web instance dies → LB routes around it, MIG replaces it. Redis down → degrades to memory/DB (no outage). Mongo primary down → secondary+arbiter elect a new primary.
- **Next levers (not yet done):** Memorystore (managed Redis HA) instead of self-hosted; true read fan-out (`secondaryPreferred`) after a read-after-write audit; a 2nd full secondary (PSS) or bigger Mongo nodes if read load grows.

---

### Legend
- ✅ **In the repo:** the Node server, `next.config.ts`, `Dockerfile`, `docker-compose.yml`, `cloudbuild.yaml`, `scripts/`, all `src/app` / `src/lib` / models, caching, background timers, integrations.
- 🟦 **GCP infra (not in the repo, lives in `thyleads-dashboard`):** the LB + url-map + managed cert, the MIG + instance template, Artifact Registry, Secret Manager, the Redis container, and the MongoDB replica set.

> The earlier rendered diagram `docs/architecture.png` reflects the **old single-VM** target and is superseded by the ASCII diagram in §1.
