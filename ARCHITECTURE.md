# ThyLeads Portal — Complete Architecture

A multi-tenant B2B lead-gen / SDR operations platform. Internal **pods** (teams) run
outbound email campaigns for **client** companies, manage accounts & leads, move
meetings through a pipeline, and operate a unified inbox — backed by Smartlead, Google
Sheets, Google Calendar, and enrichment providers.

- **Repo:** `iamakashsinghrajput/Thyleadspods` · default branch `master`
- **Live:** `https://portal-thyleads.com` (+ `www`)
- **Stack:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind · MongoDB (Mongoose, replica set) · Redis (ioredis) · long-running Node (Docker) on GCP

---

## 0. Folder layout — Thyleads · Agencies · Enterprise

Code is grouped by the product it serves. Pages use Next.js **route groups** — a folder name in
parentheses is ignored in the URL, so every address stays exactly the same.

| Product | Pages & APIs (`src/app`) | Components | Libraries |
|---------|--------------------------|------------|-----------|
| **Thyleads** — internal dashboard (Master tabs, clients, pods, attendance) | `src/app/(thyleads)/…` · `src/app/(thyleads)/api/…` | `src/components/thyleads/` | `src/lib/thyleads/` |
| **Agencies** — what agency clients use (client portal, organizations, org seats) | `src/app/(agencies)/…` · `src/app/(agencies)/api/…` | `src/components/agencies/` | `src/lib/agencies/` |
| **Enterprise** — SDR Head, SDR and AE workspaces | `src/app/(enterprise)/…` · `src/app/(enterprise)/api/…` | `src/components/enterprise/` (`head`, `sdr`, `ae`, `command-center`) | `src/lib/enterprise/` |
| **Shared** — used by more than one product | pages that branch by role (`/`, `/campaigns`, `/dialer`, `/inbox`, `/templates`, `/mailboxes`, `/leaderboard`, `/members`, auth) and shared APIs stay in `src/app/` | the rest of `src/components/` (e.g. `client/` = the client workspace shown both inside Thyleads and in the client portal) | the rest of `src/lib/` (models, auth, dialer, Smartlead/Instantly, inbox sync…) |

Rule of thumb: code used by only one product goes in that product's folder; code used by two or more stays shared.

---

## 1. All Pages (App Router — `src/app`)

| Route | File | Purpose | Access |
|-------|------|---------|--------|
| `/` | `app/page.tsx` | Home dashboard: Client Projects table + pod dashboard, month/year filters | superadmin / admin / pod |
| `/client/[id]` | `app/client/[id]/page.tsx` | **Core client workspace** — tabs: Meeting Details, Campaign Details, Inbox, Data Building (Accounts/Leads), Verified Database, Watchlist, Look-a-like, Account Intelligence, Templates, Reports, Mailboxes, Onboarding | internal roles |
| `/client/[id]/accounts/[domain]` | `…/accounts/[domain]/page.tsx` | Account detail: overview, intelligence, leads, campaigns, notes, news | internal roles |
| `/client/[id]/campaigns/[campaignId]` | `…/campaigns/[campaignId]/page.tsx` | Campaign detail within a client | internal roles |
| `/campaigns` | `app/campaigns/page.tsx` | Global campaigns list | internal roles |
| `/campaigns/[id]` | `app/campaigns/[id]/page.tsx` | Global campaign detail | internal roles |
| `/inbox` | `app/inbox/page.tsx` | Master unified inbox (Smartlead replies, full sent+reply thread) | internal roles |
| `/mailboxes` | `app/mailboxes/page.tsx` | Sending mailbox health / management | internal roles |
| `/master-accounts` | `app/master-accounts/page.tsx` | Cross-project master accounts | admin / superadmin |
| `/members` | `app/members/page.tsx` | Users, invites, roles, pod assignment, impersonation | superadmin |
| `/pod/[id]` | `app/pod/[id]/page.tsx` | Pod (team) view | internal roles |
| `/templates` | `app/templates/page.tsx` | Email template library | internal roles |
| `/signatures` | `app/signatures/page.tsx` | Email signature builder | internal roles |
| `/signatures/preview-in-gmail` | `…/preview-in-gmail/page.tsx` | Signature preview helper | internal roles |
| `/reports` | `app/reports/page.tsx` | Reporting | internal roles |
| `/attendance` | `app/attendance/page.tsx` | Attendance / regularize / leave | internal roles |
| `/outbound` | `app/outbound/page.tsx` | Outbound pilot engine (discover → score → stakeholders) | admin / superadmin |
| `/onboarding` | `app/onboarding/page.tsx` | Client onboarding hub | internal roles |
| `/onboarding/intake` | `app/onboarding/intake/page.tsx` | Intake form (internal) | internal roles |
| `/onboarding-form/[token]` | `…/[token]/page.tsx` | **Public** client-facing onboarding intake (tokenized) | public |
| `/invite/[token]` | `app/invite/[token]/page.tsx` | **Public** accept invite / set password (tokenized) | public |

Root `app/layout.tsx` wraps everything in the provider stack + `AppShell` (sidebar +
header). The **client portal** (the `client` role's experience) is not its own route —
it renders inside `/client/[id]` via `components/client-portal.tsx` with an
admin-controlled, restricted tab set (`effectivePortalTabs`). There is **no Next.js
middleware**; authz is enforced client-side (gates) and per-API-route (actor role).

---

## 2. Roles & Access Model

Four roles (`user.role`): **superadmin**, **admin**, **pod** ("member" / internal SDR),
**client** (customer).

- **superadmin** — everything incl. `/members` + impersonation (`akash@thyleads.com` primary).
- **admin** — manage clients, accounts/leads (incl. destructive reset/DNC), verify, campaigns.
- **pod** — operate assigned clients; **cannot delete account/lead data** (reset & DNC are admin-only, enforced server-side and hidden in UI).
- **client** — restricted portal, only admin-selected tabs; cannot reach internal-only endpoints (e.g. `/api/accounts/page` is superadmin/admin/pod only).

Every mutating API route resolves the actor's role from the `actor` email
(`actorRole()` pattern) and rejects unauthorized roles. UI gating is secondary; the API
is authoritative. Auth = Google sign-in (`@react-oauth/google`, restricted to
`@thyleads.com`, verified server-side via Google `tokeninfo`) + password (`bcryptjs`);
OTP for some flows.

---

## 3. Request Lifecycle (URL → pixels)

1. **DNS** — apex `portal-thyleads.com` + `www` resolve to the load-balancer anycast IP `8.233.86.209` (only public IP; servers change behind it without DNS changes).
2. **GCP External HTTPS LB** terminates TLS (Google-managed cert) and routes by URL:
   - `/api/inbox/webhook/*` → **worker** backend (all Smartlead webhooks land on the one worker).
   - everything else → **web** backend (the autoscaling group).
   - HTTP `:80` → 301 → HTTPS.
3. **Web instance** (one of N in MIG `web-mig`) runs the Next.js Node server on `:3000`, reads from **Redis** (shared L2) + **MongoDB** (replica set), returns HTML/JSON.
4. **Browser** hydrates React (`src/app`, `src/components`); subsequent `fetch` to `/api/*` go back through the LB.

```
user ─HTTPS─► DNS ─► LB 8.233.86.209 ─► web backend (MIG "web-mig", autoscale 2→6, APP_ROLE=web)
                          │                       └─ reads/writes ─► Redis 10.160.0.2:6379 + Mongo rs0
                          └─ /api/inbox/webhook/* ─► worker (VM "app-thyleads", APP_ROLE=worker)
Smartlead ─webhook────────────────────────────────┘  (bg inbox sync, scheduled-send, Mongo arbiter)
```

---

## 4. Runtime Topology (GCP project `thyleads-dashboard`, `asia-south1`)

| Component | Resource | Detail |
|---|---|---|
| **Load balancer** | `thyleads-lb` url-map + https-proxy | Static IP `8.233.86.209`, managed cert (auto-renew). Path: webhook→worker, default→web; HTTP→HTTPS redirect. |
| **Web tier** | Regional MIG **`web-mig`** | COS VMs, autoscale **2→6** @ 60% CPU, `APP_ROLE=web` (stateless). Backend `web-backend`, health `web-hc` → `/api/health:3000`. |
| **Worker** | VM **`app-thyleads`** | Runs same image as `APP_ROLE=worker` — the only place running background jobs + receiving the Smartlead webhook. Co-hosts the Mongo **arbiter**. |
| **Cache** | **Redis** container on `mongo-thyleads` | `10.160.0.2:6379` (auth, `maxmemory 512mb allkeys-lru`). Shared L2; best-effort (degrades to memory/DB if down). |
| **Database** | **MongoDB replica set `rs0`** | PRIMARY `mongo-thyleads` `.2` · SECONDARY `mongo-thyleads-2` `.6` · ARBITER `.3` (on worker VM → auto failover). keyFile internal auth, `readPreference=primaryPreferred`. |
| **Registry** | Artifact Registry `…/thyleads-app/web` | Web + worker run the same image; role set by `APP_ROLE`. |
| **Secrets** | Secret Manager `thyleads-app-env` | `MONGO_URI`, `REDIS_URL`, Smartlead/SMTP/Anthropic keys, `INBOX_WEBHOOK_SECRET`, … Web fetches at boot via SA; worker keeps `~/app/.env.local`. |

### Web / worker split (`APP_ROLE`) — why horizontal scaling is safe
`src/instrumentation.ts register()` starts background workers
(`inbox-background-sync`, `scheduled-send`) **only when `APP_ROLE=worker`**. `/api/inbox`
skips its per-request Smartlead sweep when `APP_ROLE=web`. So only the worker polls
Smartlead at volume (no N× rate-limit, no duplicate sends); web instances are stateless
readers.

---

## 5. Directory Layout

```
src/
  app/            Pages (§1) + api/ route handlers (173 routes, §7)
  instrumentation.ts   Starts worker-only background timers (APP_ROLE gated)
  components/     Shared UI (app-shell, sidebar, project-table, client-portal, flip-stats, pipeline-*, …)
    client/       Per-client workspace UI (accounts, leads, campaigns, inbox, look-a-like, filters modal, …)
    onboarding/ outbound/
  lib/
    models/       ~45 Mongoose schemas
    *.ts          Domain logic, sync engines, caches, contexts, helpers
    outbound/     Outbound pilot engine (phased agents)
    onboarding/
  types/
Dockerfile  docker-compose.yml  cloudbuild.yaml  next.config.ts
scripts/  gcp-deploy.sh  gcp-push.sh  vm-web-startup.sh
```

---

## 6. Data Layer (MongoDB, ~45 models in `lib/models`)

- **Projects/org:** `project`, `pod`, `user`, `counter`, `deleted-seed-email`, `portal-credential-send`
- **Accounts:** `accounts-sheet` (raw synced rows + columns + manualDnc), `project-account` (materialized doc the UI reads), `account`, `accounts-daily-snapshot` (count history / shrink-guard baseline), `account-news`, `account-note`, `watchlist`
- **Leads:** `leads-sheet`, `lead`, `account-lead-link` (lead↔account join: stage, verified, dnc, campaignIds/Names, name/email)
- **Meetings/pipeline:** `client-detail` (pipeline/meeting rows), `client-metric`, `remark`
- **Campaigns:** `client-campaign`, `campaign-snapshot`, `campaigns-list-snapshot`, `smartlead-cache` (master-leads cache)
- **Inbox:** `inbox-thread`, `inbox-message`, `inbox-attachment`, `inbox-sync-state`, `pending-category-update`, `scheduled-send`
- **Outbound:** `outbound` · **Onboarding:** `onboarding`, `project-document`, `otp`
- **HR:** `attendance`, `leave-request`, `regularize`
- **Comms:** `notification`, `signature`, `signature-asset`, `template`

**Account identity = domain only** (`acctKey == domain`; `ProjectAccount` unique on
`projectId + acctKey`). Company+domain identity was tried and reverted (broke
subsidiaries sharing a domain). Connection (`lib/mongodb.ts`) is RS-aware,
`primaryPreferred`, pooled; most heavy reads are served from Redis anyway.

---

## 7. API Surface (`src/app/api`, 173 route handlers)

| Area | # | Notable |
|------|---|---------|
| `outbound` | 28 | pilot run / scoring / stakeholders / integrations |
| `accounts` | 22 | `page` (paginated read), `dnc`, `junk`, `verify`, `reset`, `connect-sheet`, `columns`, `tags`, `detail`, `add-to-campaign` |
| `onboarding` | 17 | intake, documents, tokens |
| `portal` | 16 | client-portal-scoped reads (`smartlead`, `inbox`, `leads`, `accounts`, `meetings`) |
| `admin` | 14 | backfills, portal credentials, maintenance |
| `leads` | 12 | `list`, `dnc`, `stage`, `verify`, `reset`, `connect-sheet`, `columns`, `upload` |
| `auth` | 12 | login, google, approvals, OTP, invites |
| `smartlead` | 10 | `campaigns/[id]/{leads,sequences,schedule,email-accounts,status,test-email}` |
| `inbox` | 8 | threads, messages, categories, **webhook** (→ worker) |
| `client-campaigns` | 5 | CRUD + publish-to-Smartlead |
| `watchlists` 4 · `calendar` 4 | | shortlists; Google Calendar |
| singletons | | `projects`, `users`, `pods`, `details`, `metrics`, `meetings`, `templates`, `signatures`, `master-leads`, `notifications`, `health`, `attendance`, `leave`, `regularize` |

---

## 8. Caching & Read Path (DB-first)

Golden rule: **a browser-facing route never blocks on a live external call.** Reads come
from Mongo/Redis; external syncs run in the background.

- **`lib/server-cache.ts` `wrap(key, ttl, loader)`** — two-tier: L1 per-instance memory (≤8s) + L2 shared Redis (`sc:*`). Expensive inbox aggregations compute ~once per TTL across the fleet. **Cached values must be plain JSON** (no `Map`/`Set` — rebuild those locally from cached arrays; caching a `Map` once 500'd every `/api/inbox`).
- **`lib/smartlead.ts`** — DB-backed (`SmartleadCache`) + in-memory SWR. Every live Smartlead call is **fail-fast**: during a rate-limit cooldown it throws immediately rather than sleeping, so no request hangs. Only the worker calls Smartlead.
- **`lib/master-leads-sync.ts`** — periodically pulls all campaign leads into `smartlead-cache`; account-detail and leads-list resolve campaign membership from this cache (a cache read on the request path; sync is backgrounded).
- **`lib/background-sync.ts`** — `runOnce` / `runOnceAwait` TTL-throttled background tasks (accounts/leads sheet sync, account-lead-map rebuild, master-leads).
- **`lib/use-cached-fetch.ts`** — client SWR: instant cache, dedup, sessionStorage persistence, **revalidate on tab focus/visibility**, exposes `loading` (first paint) + `refreshing` (any in-flight incl. cached). `useAccountsPaged` (in the client page) mirrors this for cursor-paginated accounts.

---

## 9. Domain Modules

- **Accounts** — Google Sheet → `accounts-sync` → `AccountsSheet`; materialized to
  `ProjectAccount` by `rebuildProjectAccounts` (`accounts-collection`). Read via
  `/api/accounts/page` (cursor-paginated), grouped by SLD root for display.
- **Leads** — Sheet → `leads-sync` → `LeadsSheet`; joined to accounts via
  `account-lead-map` → `AccountLeadLink`. `/api/leads/list` enriches each lead with inbox
  status, the parent account's column values (`accountExtras`), and campaign membership
  (master-leads cache, matched by email then domain+name).
- **Verified Database** — admin-only verified accounts + verified leads; campaigns run from here.
- **Watchlist** — shared per-project account shortlists (5-step wizard); reuses the Accounts table via `?watchlist=<id>`.
- **Look-a-like** (`lookalike-section.tsx`) — define an ICP via the shared Filters modal; ranks the project's accounts by how many criteria they match.
- **Campaigns** — local `client-campaign` linked to Smartlead; 4-step setup wizard
  (Import Leads → Sequences → Setup → Final Review). Campaign Details reads
  `CampaignSnapshot` (DB-first); worker syncs Smartlead in the background.
- **Inbox** — Smartlead replies → `InboxThread`/`InboxMessage`; real-time via **webhook**
  (only reliable path: 200 req/min cap, no recent-replies API). Setting a category
  auto-creates a Meeting Details pipeline row. Client portal shows replies-only; master
  inbox shows the full sequence. `cid:` inline images stripped (`sanitize-email-html`).
- **Meetings / Pipeline** — `ClientDetail` rows move through per-client stage sets
  (`client-data.ts`: WISE / THYLEADS / LOCATE365 / default). Cards + status dropdowns are client-specific.
- **Outbound pilot** (`lib/outbound`) — phased agents (enrich → score → stakeholders) via CoreSignal/Apollo.
- **Onboarding · Members · Pods · Attendance** — supporting modules.

---

## 10. Integrations

- **Smartlead** — campaigns, sequences, leads, mailboxes, inbox. **Never `await` a live call in a request handler** (can freeze all users 30–60s) — fail-fast + background-only + snapshots. Inbox real-time = webhook (→ worker).
- **Google Sheets** (`google-sheets.ts`) — account/lead source; **shrink guard** (§11).
- **Google Calendar** (`google-calendar.ts`) — meeting scheduling (OAuth, `GOOGLE_CLIENT_SECRET`).
- **Email** — `nodemailer` SMTP (invites/credentials); signatures rendered via `sharp`/`@resvg/resvg-js`/`gifenc`.
- **Apollo / CoreSignal** — outbound enrichment & discovery.

---

## 11. Cross-Cutting Invariants (applied across the whole project)

- **DB-first reads, background sync.** UI endpoints read Mongo; external syncs run via `background-sync` (TTL-throttled), never blocking responses.
- **Never await Smartlead live calls on the request path.** Fail-fast; use caches/snapshots.
- **Web/worker split (`APP_ROLE`)** — only the worker runs background jobs / polls Smartlead / receives the webhook (see §4).
- **Accounts count stability** — `rebuildProjectAccounts` is serialized per project (in-process lock) + uses a deterministic key-set delete (delete only `acctKey`s absent from the current set), never time-based (`$ne:now`), so concurrent rebuilds can't transiently drop accounts.
- **Sheet shrink guard** — account/lead sync aborts if a read returns < 60% of the recent high-water mark (daily snapshots); filtered/partial reads can't wipe data; auto-recovers next clean read.
- **Account identity = domain only.**
- **Role checks on every mutation**; pod cannot delete account/lead data.
- **Client-facing UI must never say "Smartlead"** — present sending as in-built.
- **Cached values must be plain JSON** (Redis L2) — rebuild Map/Set locally.
- **Demo project** `demo-acme` served synthetic data via `lib/demo-data.ts`.
- **Lead status** is inbox-linked; "Inbox DNC" = personal unsubscribe OR >50% of an account's leads negative (distinct from manual account DNC).
- **Consistent UI** — Accounts is the canonical toolbar/layout; Leads mirrors it; filters use the shared `AccountsFiltersModal`.

---

## 12. Deploy Pipeline (GitHub is not in the path)

```
git push origin master                         (source of truth / mirror)
  └─ gcloud builds submit --config cloudbuild.yaml
        --substitutions=_TAG=<sha>,_APP_URL=https://portal-thyleads.com,_GOOGLE_CLIENT_ID=<id>
     → Artifact Registry  web:latest + web:<sha>
     → roll web-mig one instance at a time (zero-downtime):
         gcloud compute instances reset web-mig-<id> --zone asia-south1-c   (or MIG recreate-instances)
         verify /api/health == 200 between each
     → worker: re-run the container with APP_ROLE=worker on app-thyleads (if worker code changed)
```

- Build args `_APP_URL` + `_GOOGLE_CLIENT_ID` bake into the **client bundle** (reuse the previous build's values).
- VMs pull `web:latest` + the latest Secret Manager version **at boot**, so a rolling reset/recreate picks up new code *and* new env. After deploy, hard-reload the browser tab to drop the old JS bundle.
- The older `scripts/gcp-push.sh` / `gcp-deploy.sh` (GCS bucket + single VM) path is **superseded** — do not use it.

---

## 13. Scaling & Failure Modes

- **Horizontal:** raise the MIG max (CPU autoscale) — no DNS/code change. The web/worker split keeps Smartlead load constant regardless of web count.
- **Stateless web** (no sticky sessions); shared state in Redis + Mongo RS.
- **Failures:** web instance dies → LB routes around it, MIG replaces it. Redis down → degrade to memory/DB (no outage). Mongo primary down → secondary + arbiter elect a new primary.

---

## 14. Contributor Conventions

- **No code comments** in source files.
- **No "Claude" co-author** trailer on commits (Akash Singh is sole author).
- Reuse existing components/layers; match surrounding style; brand color `#6800FF`.
- Prefer the **code-review-graph** MCP tools for exploration before Grep/Read.
- Typecheck before deploy: `NODE_OPTIONS=--max-old-space-size=8192 npx tsc --noEmit -p tsconfig.json`.
- Heavy panels are `React.memo`'d with stable props; large tables virtualized (`@tanstack/react-virtual`).
```
