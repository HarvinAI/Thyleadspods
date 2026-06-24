# Thyleads Platform — System Design (HLD + LLD)

> Architecture reference for the Thyleads B2B lead-gen platform (portal-thyleads.com).
> Covers GCP services, compute (VMs), datastore, external integrations, request/deploy
> flows, background workers, and the access-control model.
>
> Stack at a glance: **Next.js 16.2 (App Router) · React 19 · TypeScript · Mongoose 9 / MongoDB**,
> packaged as a single long-running **Node 24** server (standalone build) in Docker, served from a
> **GCP Managed Instance Group** behind a **Cloud Load Balancer**, with a separate **worker VM** for
> background sync. ~41 Mongo collections, ~32 API route groups.

---

## 1. High-Level Design (HLD)

### 1.1 System context

```mermaid
flowchart TB
  subgraph Users
    SA[Super Admin]
    AD[Admin]
    MB[Member / Pod]
    CL[Client]
  end

  subgraph Edge["GCP Edge"]
    DNS[(portal-thyleads.com<br/>DNS)]
    LB[Cloud HTTPS Load Balancer<br/>VIP 8.233.86.209]
  end

  subgraph Compute["GCP Compute Engine — project: thyleads-dashboard"]
    MIG[[web-mig — Managed Instance Group<br/>asia-south1-c]]
    W1[web-mig-kkd7<br/>Next.js Node server :3000]
    W2[web-mig-xglq<br/>Next.js Node server :3000]
    WK[app-thyleads<br/>worker VM · asia-south1-a<br/>background sync loops]
    MIG --- W1
    MIG --- W2
  end

  DB[(MongoDB<br/>via MONGO_URI<br/>~41 collections)]

  subgraph Ext["External Services"]
    SL[Smartlead<br/>email engine]
    G[Google APIs<br/>OAuth · Calendar · Sheets]
    EN[Enrichment<br/>Apify · Coresignal · Apollo · SERP]
    MAIL[Email out<br/>Resend / SMTP]
    AI[Anthropic · Tavily]
  end

  SA & AD & MB & CL --> DNS --> LB --> MIG
  W1 & W2 --> DB
  WK --> DB
  W1 & W2 --> SL & G & EN & MAIL & AI
  WK --> SL & G & EN

  subgraph CICD["Delivery"]
    CB[Cloud Build]
    AR[(Artifact Registry<br/>thyleads-app/web)]
    CB --> AR --> MIG
  end
```

### 1.2 Logical components

| Layer | Responsibility |
|-------|----------------|
| **Web tier** (`web-mig`, 2 VMs) | Serves the Next.js app: SSR pages, React UI, and all `/api/*` route handlers. Stateless per request; horizontally scaled behind the LB. |
| **Worker tier** (`app-thyleads`, 1 VM) | Runs background sync loops (inbox, campaigns, snapshots, scheduled sends) so the request path never blocks on slow third-party calls. |
| **Datastore** | One MongoDB deployment (reached via `MONGO_URI`) holding all persistent state across ~41 collections. |
| **In-memory caches** | Per-process route caches + DB-first reads (the app is a single long-lived Node process, so module-level `Map`s persist across requests). |
| **External integrations** | Smartlead (sending/analytics), Google (auth, calendar, sheets), enrichment vendors, transactional email. |

### 1.3 Core product modules (32 API groups)

`access · accounts · activity · admin · attendance · auth · calendar · campaigns ·
client-campaigns · details · health · inbox · leads · leave · master-leads · meetings ·
metrics · notifications · onboarding · outbound · pods · portal · projects · regularize ·
reports · seed-data · signatures · smartlead · templates · users · watchlists · cleanup-import`

---

## 2. GCP Services Inventory

| GCP Service | Usage | Identifiers |
|-------------|-------|-------------|
| **Compute Engine — Managed Instance Group** | Hosts the user-facing web app (auto-recreated, rolling restarts) | `web-mig` → `web-mig-kkd7`, `web-mig-xglq` · zone `asia-south1-c` |
| **Compute Engine — standalone VM** | Background worker (sync loops, snapshots) | `app-thyleads` · zone `asia-south1-a` |
| **Cloud Load Balancing (HTTPS)** | Public entrypoint, TLS termination, fan-out to MIG instances | VIP `8.233.86.209` → `portal-thyleads.com` |
| **Cloud Build** | Builds the Docker image from source on each release | `cloudbuild.yaml`, machine `E2_HIGHCPU_8`, timeout 1500s |
| **Artifact Registry** | Stores the built container images | `asia-south1-docker.pkg.dev/thyleads-dashboard/thyleads-app/web:{latest,<commit>}` |
| **VPC / Firewall** | Internal networking between LB ↔ MIG and VM ↔ MongoDB/externals | project `thyleads-dashboard`, region `asia-south1` |
| **(IAM / Secret config)** | Runtime env (`MONGO_URI`, API keys) injected into VM instances | see §6 |

> **GCP project:** `thyleads-dashboard` · **Region:** `asia-south1` (Mumbai).
> **Deployment is NOT Vercel** — although some legacy `VERCEL_*` env names exist in code, production runs on GCP Compute Engine. `REDIS_URL` is optional; in-memory caches are the primary cache layer.

### 2.1 Compute summary (VM count)

| Role | Count | Where |
|------|-------|-------|
| Web server (MIG) | **2** | `web-mig-kkd7`, `web-mig-xglq` (asia-south1-c) |
| Background worker | **1** | `app-thyleads` (asia-south1-a) |
| **Total VMs** | **3** | |

---

## 3. Data Store

**1 MongoDB deployment** (connected via `MONGO_URI`, Mongoose ODM) — **~41 collections**, grouped below. There is no managed GCP database; MongoDB is the single source of truth, with in-memory + snapshot caches in front of slow paths.

```mermaid
erDiagram
  PROJECT ||--o{ PROJECT_ACCOUNT : has
  PROJECT ||--o{ CLIENT_CAMPAIGN : runs
  PROJECT ||--o{ CLIENT_DETAIL : "meetings/pipeline"
  PROJECT ||--o{ INBOX_THREAD : receives
  PROJECT_ACCOUNT ||--o{ ACCOUNT_LEAD_LINK : groups
  ACCOUNT_LEAD_LINK }o--|| LEAD : references
  USER }o--|| PROJECT : "client.projectId"
  POD ||--o{ USER : members
  CLIENT_CAMPAIGN ||--o{ CAMPAIGN_SNAPSHOT : "synced stats"
  INBOX_THREAD ||--o{ INBOX_MESSAGE : contains
```

| Domain | Collections |
|--------|-------------|
| **Identity & access** | `user`, `pod`, `otp`, `portal-credential-send`, `deleted-seed-email` |
| **Clients & targets** | `project`, `client-metric`, `counter` |
| **Accounts (verified DB)** | `account`, `project-account`, `accounts-sheet`, `accounts-daily-snapshot`, `account-news`, `account-note`, `watchlist` |
| **Leads** | `lead`, `account-lead-link`, `leads-sheet`, `master-leads` (via API) |
| **Campaigns** | `client-campaign`, `campaign-snapshot`, `campaigns-list-snapshot`, `smartlead-cache`, `outbound`, `scheduled-send` |
| **Inbox (email)** | `inbox-thread`, `inbox-message`, `inbox-attachment`, `inbox-sync-state`, `pending-category-update`, `remark` |
| **Meetings / pipeline** | `client-detail` |
| **Onboarding & docs** | `onboarding`, `project-document`, `template`, `signature`, `signature-asset` |
| **People ops** | `attendance`, `leave-request`, `regularize`, `activity-log` |
| **System** | `notification` |

---

## 4. External Integrations

| Service | Purpose | Key env |
|---------|---------|---------|
| **Smartlead** | Email sending engine, campaign analytics, sequences, reply metrics (never awaited on the request path — background only) | `SMARTLEAD_API_KEY`, `INBOX_WEBHOOK_SECRET` |
| **Google APIs** | OAuth sign-in, Calendar (meeting booking), Sheets (account/lead sync), favicons | `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_*`, `GOOGLE_SHEETS_API_KEY`, `GOOGLE_API_KEY` |
| **Apify** | LinkedIn company/jobs/profile enrichment actors | `APIFY_API_KEY`, `APIFY_LINKEDIN_*` |
| **Coresignal** | Firmographic / signal enrichment | `CORESIGNAL_API_KEY`, `CORESIGNAL_CREDITS_BUDGET` |
| **Apollo** | Contact / company data | `APOLLO_API_KEY` |
| **SERP API** | Search-based account signals | `SERPAPI_API_KEY` |
| **Resend / SMTP** | Transactional & onboarding email | `RESEND_API_KEY`, `SMTP_HOST/PORT/USER/PASS`, `ONBOARDING_EMAIL_FROM` |
| **Anthropic / Tavily** | AI assist + research (onboarding/MCP) | `ANTHROPIC_API_KEY`, `TAVILY_API_KEY`, `ONBOARDING_MCP_*` |

---

## 5. Low-Level Design (LLD)

### 5.1 Request path (web tier)

```mermaid
sequenceDiagram
  participant U as Browser
  participant LB as Cloud LB
  participant N as Next.js (MIG VM)
  participant C as In-memory cache
  participant DB as MongoDB
  participant X as External API

  U->>LB: HTTPS request
  LB->>N: route to healthy instance
  N->>C: check route/cache layer
  alt cache hit
    C-->>N: cached payload
  else miss
    N->>DB: DB-first read
    DB-->>N: documents
    N->>C: warm cache
  end
  N-->>U: SSR page / JSON
  Note over N,X: External calls (Smartlead, etc.) are<br/>NEVER awaited here — queued to worker
```

**Key principle:** route handlers do DB-first reads and serve from snapshots/caches; any slow third-party call is delegated to the worker so a single user can't freeze all instances.

### 5.2 Deployment pipeline

```mermaid
flowchart LR
  DEV[git push master] --> CB[gcloud builds submit<br/>cloudbuild.yaml]
  CB --> IMG[Docker build<br/>node:24-slim standalone]
  IMG --> AR[(Artifact Registry<br/>web:latest + web:&lt;commit&gt;)]
  AR --> R1[reset web-mig-kkd7]
  AR --> R2[reset web-mig-xglq]
  R1 --> H1{/api/health 200?}
  R2 --> H2{/api/health 200?}
  H1 & H2 --> LIVE[Zero-downtime rollout]
```

Release runbook:
1. `gcloud builds submit --project thyleads-dashboard --config cloudbuild.yaml --substitutions=_GOOGLE_CLIENT_ID=…,_APP_URL=https://portal-thyleads.com,_TAG=<commit> .`
2. `gcloud compute instances reset web-mig-kkd7 --zone asia-south1-c` → wait for `/api/health` = 200.
3. Repeat for `web-mig-xglq` (one at a time = zero downtime).
4. The worker VM (`app-thyleads`) is rolled separately when worker code changes.

> A GitHub push alone does **not** deploy — releases are a manual Cloud Build + MIG reset.

### 5.3 Background workers (worker VM + in-process loops)

```mermaid
flowchart TB
  subgraph WK[app-thyleads worker]
    IB[Inbox background sync<br/>active-thread refresh + discovery]
    CS[Campaign sync<br/>CampaignSnapshot from Smartlead]
    AS[Accounts daily snapshot<br/>+ signal enrichment]
    SS[Scheduled-send processor]
  end
  IB --> DB[(MongoDB)]
  CS --> DB
  AS --> DB
  SS --> DB
  IB -. webhook .- SL[Smartlead]
  CS --> SL
```

| Loop | Source | Cadence (configurable) |
|------|--------|------------------------|
| Inbox active refresh | `inbox-background-sync.ts` | `INBOX_ACTIVE_REFRESH_MS` |
| Inbox discovery | `inbox-background-sync.ts` | `INBOX_DISCOVER_MS` |
| Campaign snapshots | `campaign-sync.ts` | tick interval |
| Scheduled sends | `scheduled-send.ts` | 30s |
| Smartlead/account fetch | bounded concurrency workers | rate-budgeted (≤ Smartlead 200 req/min) |

Inbox real-time path relies on the **Smartlead webhook** (`INBOX_WEBHOOK_SECRET`) since Smartlead has no recent-replies API.

### 5.4 Caching & consistency layers

- **DB-first reads** — endpoints read Mongo; campaign/inbox detail endpoints read only their **snapshot** collections (`campaign-snapshot`, etc.), never Smartlead live.
- **In-memory module caches** — `ACCOUNTS_CACHE`, route caches, `wrap()` server cache (short TTL, e.g. reports 8s) — persist across requests within a VM.
- **Client-side caches** — `use-cached-fetch`, keep-alive mounted tabs in the client portal.
- **Snapshots** — `accounts-daily-snapshot`, `campaign(s)-snapshot` decouple heavy/slow aggregation from the request path.

### 5.5 Access control (RBAC) model

```mermaid
flowchart LR
  SUP[Super Admin] -->|/access page| ACL[User.accessTabs + User.clientAccess<br/> · Project.clientPortalTabs]
  ACL --> ME[/api/auth/me]
  ME -->|25s poll + on focus| UI[Sidebar / Portal live update]
```

- **`User.accessTabs`** — grant list of visible nav/portal tabs per user.
- **`User.clientAccess`** — per-client `write | read | none` (role-aware default: staff = write, client = read unless granted).
- **`Project.clientPortalTabs`** — single source of truth for a client's visible portal tabs (synced with the Access Control page).
- Changes propagate automatically via the `/api/auth/me` poll (no re-login).

---

## 6. Runtime Configuration (env)

Injected into the VM instances at runtime (not baked into the image, except the two `NEXT_PUBLIC_*` build args):

- **Core:** `MONGO_URI`, `APP_URL` / `NEXT_PUBLIC_APP_URL`, `APP_ROLE` (web vs worker), `NODE_ENV`
- **Auth:** `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_*`
- **Sending/inbox:** `SMARTLEAD_API_KEY`, `INBOX_WEBHOOK_SECRET`, `INBOX_*` tuning
- **Enrichment:** `APIFY_*`, `CORESIGNAL_*`, `APOLLO_API_KEY`, `SERPAPI_API_KEY`, `GOOGLE_SHEETS_API_KEY`
- **Email/AI:** `RESEND_API_KEY`, `SMTP_*`, `ANTHROPIC_API_KEY`, `TAVILY_API_KEY`, `ONBOARDING_MCP_*`

---

## 7. Summary

| Question | Answer |
|----------|--------|
| GCP project / region | `thyleads-dashboard` / `asia-south1` |
| How many VMs? | **3** — 2 web (MIG `web-mig-kkd7`, `web-mig-xglq`) + 1 worker (`app-thyleads`) |
| How many databases? | **1 MongoDB** deployment, **~41 collections** |
| GCP services | Compute Engine (MIG + VM), Cloud Load Balancing, Cloud Build, Artifact Registry, VPC/Firewall |
| Public entry | LB VIP `8.233.86.209` → `portal-thyleads.com` |
| Image | `asia-south1-docker.pkg.dev/thyleads-dashboard/thyleads-app/web` |
| Framework | Next.js 16.2 standalone on Node 24, React 19, Mongoose 9 |
| Key externals | Smartlead, Google (OAuth/Calendar/Sheets), Apify, Coresignal, Apollo, SERP, Resend/SMTP, Anthropic/Tavily |
```
