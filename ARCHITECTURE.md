# ThyLeads Portal — Design & Architecture

> [!IMPORTANT]
> **Status (2026-06-04): production was on Vercel serverless; decision taken to migrate to a single long-running VM (Option A).**
> Evidence it *was* serverless: live `/api/inbox` returned `Server: Vercel`, IP `64.29.17.65`. That broke the code's single-process assumptions (cold caches, useless dedup, `setInterval` sync that never ran) and caused ~4s TTFB. **The diagram below is now the TARGET we're moving to** (a VM — what the code is built for). Migration kit is in the repo: `docker-compose.yml`, `Caddyfile`, `/api/health`, and the step-by-step runbook **[`docs/DEPLOY-VM.md`](docs/DEPLOY-VM.md)**. See **§8** for the diagnosis. Until DNS is cut over, the live site is still Vercel.

> Production domain: **portal-thyleads.com** · Stack: **Next.js 16 (App Router) · React 19 · TypeScript · Tailwind v4 · MongoDB (Mongoose)** · **Intended** runtime: a single long-running Node server (Docker). **Actual** runtime: Vercel serverless (see correction above).

This document traces a request from the moment a user types the URL all the way to the rendered page, then describes the runtime topology, application layers, data/read paths, and the cross-cutting flows (auth, inbox sync, scheduled send, webhooks).

![ThyLeads Portal — System Architecture](docs/architecture.png)

> Rendered diagram: [`docs/architecture.png`](docs/architecture.png) · source: [`docs/architecture.html`](docs/architecture.html)

**Legend** — what's grounded vs. inferred:
- ✅ **In the repo:** the Node server, `next.config.ts`, `Dockerfile`, all `src/app` / `src/lib` / models, caching, background timers, integrations.
- 🟦 **Inferred / external infra (not in the repo):** DNS A-record, the TLS-terminating reverse proxy / load balancer in front of `:3000`, and that MongoDB runs on a GCP VM (per project notes — `MONGO_URI`).

---

## 1. End-to-end request lifecycle — URL → rendered page

```
┌──────────┐  1. type portal-thyleads.com/client/p1
│ Browser  │─────────────────────────────────────────────┐
└──────────┘                                              │
     │ 2. DNS resolve                                      ▼
     │   browser cache → OS resolver → recursive resolver ┌─────────────────────┐
     │   → .com TLD → authoritative NS for thyleads.com   │ 🟦 DNS  (A record)   │
     │   ← returns IPv4 (the GCP VM's public IP)          │  portal-thyleads.com │
     │◄───────────────────────────────────────────────────│   → 34.x.x.x        │
     │                                                     └─────────────────────┘
     │ 3. TCP :443 + TLS handshake (SNI=portal-thyleads.com)
     ▼
┌──────────────────────────── GCP Compute Engine VM (single host) ───────────────────────────┐
│                                                                                              │
│   ┌────────────────────────┐   4. terminate HTTPS, proxy → 127.0.0.1:3000                   │
│   │ 🟦 Edge / reverse proxy │   (Nginx / Caddy / GCP LB — inferred, not in repo)            │
│   │  TLS, gzip/br, routing  │                                                                │
│   └───────────┬────────────┘                                                                 │
│               │ HTTP :3000                                                                   │
│   ┌───────────▼─────────────────────────── Docker container ─────────────────────────────┐  │
│   │  image: employee-tracking  (node:24-slim, EXPOSE 3000)                                │  │
│   │  CMD: node server.js   ← Next.js 16 standalone server (ONE long-running process)      │  │
│   │                                                                                        │  │
│   │   5. Next.js router decides: static asset │ prerendered doc │ RSC │ API route         │  │
│   └────────────────────────────────────────────────────────────────────────────────────┘  │
│               │                                   │                                          │
│               │ reads/writes                      │ outbound HTTPS                           │
│               ▼                                   ▼                                          │
│   (other VM / same VPC)                  external SaaS APIs                                  │
│   ┌────────────────────┐                 Smartlead · Anthropic · Apollo · Google · SMTP     │
│   │ MongoDB (self-host)│                 Coresignal · Apify · SerpAPI · Tavily              │
│   │  MONGO_URI          │                                                                    │
│   └────────────────────┘                                                                    │
└──────────────────────────────────────────────────────────────────────────────────────────┘
     │ 6. HTML shell (Cache-Control: no-cache) + 7. hashed JS/CSS (immutable, 1yr)
     ▼
┌──────────┐  8. hydrate → useAuth reads localStorage(thyleads_user)
│ Browser  │  9. client fetch() → /api/* (cache:"no-store") → JSON → render panes
└──────────┘
```

**Why it's shaped this way**
- `next.config.ts` → `output: "standalone"` produces a self-contained `server.js`.
- HTML documents are served `Cache-Control: no-cache, must-revalidate` (so deploys show up on reload); `/_next/static/*` is content-hashed and `immutable` (1yr).
- The whole app is **one** Node process, so module-level in-memory state (caches, the scheduler timer) is reliable — this is a vertical-scaling design, not serverless.

### Mermaid (renders as a real diagram in GitHub / VS Code)

```mermaid
flowchart LR
    U[Browser] -->|1. type URL| DNS[(🟦 DNS A-record<br/>portal-thyleads.com → IP)]
    DNS -->|2. IP| U
    U -->|3. TLS :443| PX[🟦 Reverse proxy / LB<br/>TLS termination]
    PX -->|4. HTTP :3000| N[Next.js standalone server<br/>node server.js]
    N -->|static / prerendered shell| U
    N -->|API route handlers| SVC[Service layer src/lib]
    SVC --> DB[(MongoDB<br/>Mongoose pool)]
    SVC --> EXT[External APIs<br/>Smartlead · Anthropic · SMTP · Google · …]
    EXT -->|webhook| N
    U -->|6. hydrate + fetch /api| N
```

---

## 2. Deployment / runtime topology

```
                         build time (Docker multi-stage)
  ┌──────────┐   npm ci   ┌──────────┐  COPY . .   ┌──────────┐  copy .next/standalone
  │  deps    │──────────▶ │ builder  │──npm build─▶│  runner  │  + .next/static + public
  │node:24   │            │node:24   │             │node:24   │  USER nextjs, EXPOSE 3000
  └──────────┘            └──────────┘             └────┬─────┘
                                                        │ docker run -p 3000:3000
                                                        │ --env-file .env.local --restart unless-stopped
                                                        ▼
                                            ONE container = ONE Node server
                                            ├─ HTTP request handling (pages + /api)
                                            ├─ in-memory caches (survive across requests)
                                            └─ background timers (setInterval)
                                                 ├─ scheduled-send processor (every 30s)
                                                 └─ inbox background sync (Smartlead)
```

**Deploy flow:** `docker stop employee-tracking-web` → `docker build --pull=false -t employee-tracking .` → `docker run … -p 3000:3000 --env-file .env.local --restart unless-stopped`.
Build-time `NEXT_PUBLIC_*` values are inlined into the client bundle.

---

## 3. Application layers (inside the Node server)

```
┌───────────────────────── Next.js App Router (src/app) ─────────────────────────┐
│                                                                                  │
│  PRESENTATION  (mostly "use client" + client-side data fetching)                 │
│   Pages:  /  (login OR ClientPortal)   /inbox (Master Inbox)                      │
│           /client/[id] (agency view of a client)                                 │
│           /master-accounts  /campaigns/[id]  /members  /mailboxes  /attendance   │
│   Shared UI: InboxConversation, RichReplyComposer (right-drawer), tables         │
│   Client state: useAuth (localStorage) · use-cached-fetch (sessionStorage SWR)   │
│                                                                                  │
│  ── fetch('/api/…', {cache:'no-store'}) ───────────────────────────────────┐    │
│                                                                             ▼    │
│  API LAYER  (src/app/api/** route handlers — Node runtime)                       │
│   /api/inbox/*        master inbox: list · thread GET/POST(reply, assign,         │
│                       schedule-send, star, archive, generate-reply, …) · sync ·   │
│                       webhook                                                     │
│   /api/portal/inbox/* client-scoped mirror (auth by projectId)                   │
│   /api/users · /api/notifications · /api/details · /api/accounts/* · /api/projects│
│   Auth: handler re-checks actor email → role in DB (client state NOT trusted)     │
│                                                                                  │
│  SERVICE / DOMAIN LAYER  (src/lib)                                                │
│   smartlead.ts (rate-limited + DB-cached) · onboarding/llm.ts (Anthropic)         │
│   mailer.ts (SMTP/nodemailer) · inbox-sync.ts · inbox-background-sync.ts           │
│   scheduled-send.ts (30s timer) · category-queue · pipeline-leads                 │
│   Caching: server-cache.ts (TTL Map + single-flight) · route-cache.ts ·          │
│            background-sync.ts (runOnce)                                           │
│                                                                                  │
│  DATA LAYER  (src/lib/models — Mongoose)                                          │
│   InboxThread · InboxMessage · ScheduledSend · Notification · Project · User ·    │
│   Account / ProjectAccount · …                                                   │
│   mongodb.ts: pooled connection (minPoolSize 5, maxPoolSize 50, zlib), reused     │
└──────────────────────────────────────────────────────────────────────────────┘
        │                          │                               │
        ▼ MongoDB                  ▼ external HTTPS                 ▼ inbound webhook
   InboxThread / Project / …   Smartlead / Anthropic / SMTP   Smartlead →
                               Apollo / Google / Coresignal   /api/inbox/webhook/smartlead?secret=…
```

---

## 4. Read-path pattern (DB-first + background refresh)

```
client tab opens → fetch /api/portal/inbox?projectId=p1
   └─▶ route handler:  ① DB-first read (Mongo, instant)  →  return immediately
                       ② wrap(cacheKey, 8s, …) in-memory TTL cache (single-flight)
                       ③ fire-and-forget background sync to Smartlead (NEVER awaited)
Smartlead data lands later → next poll/refetch shows it.
(DB is the source of truth for reads; external APIs are refreshed off the read path.)
```

**Cache layers, nearest-to-user first:**
`use-cached-fetch` (browser sessionStorage) → `route-cache` / `server-cache` (server module memory — survives because it's a single process) → MongoDB → external API (refreshed in background).

---

## 5. Cross-cutting flows

### 5a. Auth (server trusts nothing from the client)

```
Browser: localStorage.thyleads_user → useAuth() gates which UI renders
   every API call carries actor=email  →  handler looks up role in Mongo  →  allow / deny (403)
   Google OAuth (@react-oauth/google) appears only on the login screen,
   guarded by NEXT_PUBLIC_GOOGLE_CLIENT_ID (no client id → button not rendered).
```

### 5b. Scheduled send (durable background work on the single server)

```mermaid
sequenceDiagram
    participant C as Composer (drawer)
    participant API as /api/.../thread POST
    participant DB as MongoDB
    participant T as setInterval (30s)
    participant SL as Smartlead

    C->>API: action: schedule-send {sendAt, tz}
    API->>DB: ScheduledSend {status: pending}
    Note over C: thread shows in "Scheduled" folder
    T->>DB: find due (status:pending, sendAt<=now)
    T->>SL: replyToEmailThread(...)
    T->>DB: status:sent · thread.hasSentReply=true · lastReplyAt=now
    Note over C: thread leaves "Scheduled" → enters "Sent" → jumps to top
```

### 5c. Inbox sync + webhook

```
Pull:  periodic / on-demand → inbox-background-sync → Smartlead API → upsert InboxThread/InboxMessage
Push:  Smartlead → POST /api/inbox/webhook/smartlead?secret=INBOX_WEBHOOK_SECRET → upsert + bump thread
Reply: POST reply → Smartlead replyToEmailThread → syncThreadMessages → lastReplyAt=now (thread to top)
Assign: POST assign → set assignedTo → create Notification(forUserEmail=member) → member sees it on dashboard
```

---

## 6. Key folders

| Path | Responsibility |
|------|----------------|
| `src/app/**/page.tsx` | App Router pages (client-rendered shells) |
| `src/app/api/**/route.ts` | HTTP API handlers (Node runtime) |
| `src/components/**` | UI (inbox conversation, composer, tables, portals) |
| `src/lib/*.ts` | Services: smartlead, mailer, llm, caches, scheduler, sync |
| `src/lib/models/*.ts` | Mongoose schemas |
| `src/lib/mongodb.ts` | Pooled DB connection (reused across requests) |
| `next.config.ts` | `standalone` output + document `no-cache` headers |
| `Dockerfile` | 3-stage build → `node server.js` on :3000 |

---

## 7. External integrations (env-keyed)

| Service | Env key | Used for |
|---------|---------|----------|
| Smartlead | `SMARTLEAD_API_KEY` | campaigns, replies, message history, categories |
| Anthropic (Claude) | `ANTHROPIC_API_KEY` | "Generate Reply" + onboarding agents |
| SMTP (nodemailer) | `SMTP_HOST/PORT/USER/PASS` | forwards, OTP, notifications |
| Google | `GOOGLE_*`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | OAuth login, Sheets/Drive |
| Apollo / Coresignal / Apify / SerpAPI / Tavily | `*_API_KEY` | enrichment & research |
| MongoDB | `MONGO_URI` | primary datastore |
| Webhook | `INBOX_WEBHOOK_SECRET` | authenticates inbound Smartlead webhook |

---

### Caveats
- The **edge layer (DNS, TLS, reverse proxy/LB)** is part of your GCP infrastructure and is **not** in this repo — the boxes marked 🟦 above represent the standard/likely setup. If you share the actual Nginx/Caddy/GCP-LB config (or a `docker-compose`), this doc can be updated to pin those exactly.
- Rendering is **document-shell + client hydration + `/api` fetches** (not heavy server-side rendering), which is why the HTML is served `no-cache` and data flows through `/api/*` route handlers.

---

## 8. Reality vs. intended, and the fix (added 2026-06-04)

**Evidence the app is on Vercel serverless (not a VM):** `Server: Vercel` header, Remote Address `64.29.17.65` (Vercel Anycast), no `vercel.json` (Vercel auto-detects Next.js), GitHub remote `Thyleadspods` (push → Vercel deploy).

**Why that makes it slow** — the codebase assumes ONE long-running process; on serverless each request can hit a fresh, frozen-after-response instance:

| Mechanism (built for a VM) | What happens on Vercel | Effect |
|---|---|---|
| `server-cache.ts` / `route-cache.ts` in-memory TTL caches | per-instance, cold on most requests | cache ~always misses → every request hits DB/Smartlead |
| `background-sync.ts` `runOnce` (RUNNING/LAST_RUN Maps) | per-instance | dedup fails → duplicate work across concurrent instances |
| `inbox-background-sync.ts` `setTimeout(20s)→setInterval(120s)` | instance freezes after the response | **background refresh never runs**; only the webhook path survives (each webhook = a fresh invocation) |
| `mongodb.ts` pool (min 5 / max 50) | short-lived per-instance pool | cold start re-establishes Mongo connection; if Mongo is on a GCP VM, this is a **cross-cloud** TLS+auth+topology handshake → 2–3s |
| `/api/inbox` `await runSharedSweep` (Smartlead, 3.5s budget) | throttle state resets per instance | up to **3.5s of blocking Smartlead calls on the read path** → ~4.15s TTFB |

**Applied immediately (safe on any infra):** `/api/inbox` no longer `await`s `runSharedSweep` — categories refresh via webhook / per-thread open instead. This removes the 3.5s block from the read path. (Needs a `git push` to reach Vercel prod; local Docker builds don't.)

**The real decision (yours to make):**

- **Option A — move prod to a long-running server (recommended).** A single decent VM (the model this code is already written for). In-memory cache persists → warm/fast; `runOnce` dedup works; `setInterval` background sync actually runs → server stays fresh so the client doesn't need to poll hard; no cold starts → TTFB collapses; if Mongo is co-located in the same VPC, DB latency goes from cross-cloud to local. Vertical scaling handles 10–50× current traffic; no load balancer needed. Lowest code change — the Dockerfile + standalone build already exist.
- **Option B — make the code serverless-correct (stay on Vercel).** Move all background work to **Vercel Cron** (scheduled functions) + `waitUntil` for post-response work; replace in-memory caches with a shared store (Vercel KV/Redis or Mongo-backed); use **MongoDB Atlas in Vercel's region** to kill the cross-cloud handshake; accept that `runOnce`/in-memory dedup must become DB/lock-based. More code change, but scales horizontally.

Pick A or B and the diagram in §1 / `docs/architecture.png` gets re-rendered to match the chosen reality.
