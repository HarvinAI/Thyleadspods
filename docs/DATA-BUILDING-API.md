# Data Building: creating a new list (backend and API guide)

This document explains how a new list (a "build") is created in Data Building and what happens on the backend after the user clicks **Start**. It is written from the API's point of view, so you can explain the system without reading the UI code.

---

## 1. The big picture

Creating a list is **asynchronous**. The API call that creates it returns in about a second. The real work (finding companies, scoring them, finding people, enriching data) then runs in the background as a **state machine** stored in MongoDB.

```
┌──────────┐  POST action=create   ┌───────────────────────────┐
│  Wizard  │ ────────────────────▶ │ /api/data-building/builds │──▶ BuildRun (status: queued)
│  (UI)    │ ◀──── { id } ──────── │   (Next.js route)         │    BuildAccount / BuildLead rows
└────┬─────┘                       └───────────────────────────┘
     │ GET view=run (poll 5s)                   │
     │                                          ▼
     │                         ┌────────────────────────────────┐
     └────────────────────────▶│ build-runner.advance(runId)    │◀── worker tick every 5s
                               │ one small step per call        │    (src/instrumentation.ts)
                               └──────────────┬─────────────────┘
                                              │
              ┌───────────────────────────────┼──────────────────────────────┐
              ▼                               ▼                              ▼
     Leadgen API (Cloud Run)          Blitz API (LinkedIn)          Claude Haiku (web research)
     discover / score / leads / mau   person + company profiles     premium/custom columns
```

Three ideas explain the whole system:

1. **A build is a document (`BuildRun`) with a list of stages and a list of tasks.** Stages are what the user sees in the progress bar. Tasks are units of work, usually one external job over up to 200 domains.
2. **`advance(runId)` moves the build forward by one small step and then returns.** Calls are cheap and can be repeated safely, so many triggers can call it.
3. **External jobs follow a start, poll, collect cycle.** The runner starts a job, stores its `jobId`, checks it on later ticks, and writes the results when it finishes.

---

## 2. Key files

| Layer | File |
|---|---|
| Page / screen router | `src/components/enterprise/data-building/data-building.tsx` |
| Wizard (create list) | `src/components/enterprise/data-building/build-wizard.tsx` |
| Account picker (generate) | `src/components/enterprise/data-building/build-pick.tsx` |
| List results / progress | `src/components/enterprise/data-building/build-view.tsx` |
| **Build API** | `src/app/(enterprise)/api/data-building/builds/route.ts` |
| ICP / overview API | `src/app/(enterprise)/api/data-building/route.ts` |
| **Background engine** | `src/lib/enterprise/build-runner.ts` |
| Leadgen client | `src/lib/enterprise/leadgen.ts` |
| LinkedIn client | `src/lib/enterprise/blitz.ts` |
| Credits / pricing | `src/lib/enterprise/build-fields.ts`, `src/lib/enterprise/reveal.ts` |
| Models | `src/lib/models/build-run.ts` (`BuildRun`, `BuildAccount`, `BuildLead`, `BuildContext`), `src/lib/models/icp-profile.ts` |
| Worker boot | `src/instrumentation.ts` → `startBuildWorker()` |

---

## 3. Two journeys

| | **Generate from scratch** (`journey: "generate"`) | **Enrich existing data** (`journey: "enrich"`) |
|---|---|---|
| Input | An ICP (industries, geography, size, revenue, MAU, tech, funding, business model) | An uploaded accounts sheet and/or leads sheet |
| Where accounts come from | Discovered by the leadgen service | The user's sheet |
| Leads | Only after the user **picks** accounts (`leadMode: "selected"`) | Found automatically for every account (`all`), after picking (`selected`), or not at all (`none`, leads-only upload) |
| Scoring | Always on | Optional, against a saved ICP |

---

## 4. Data model

### `BuildRun`: one per list

| Field | Meaning |
|---|---|
| `id` | `bld_<base36 time><rand>` |
| `companyId`, `projectId` | Tenant scope. Every read checks both. |
| `journey` | `generate` or `enrich` |
| `status` | `queued` → `running` → `done` / `partial`; also `draft` (stopped or crashed, can be resumed), `error`, `cancelled` |
| `icp` | A snapshot of the ICP and lead settings (titles, leadLocations, leadsPerAccount) |
| `context` | A snapshot of the Company Profile (overview, products, won, lost, clients, DNC…) |
| `profileId` | The linked `IcpProfile` |
| `leadMode` | `""`, `all`, `selected` or `none` |
| `fields`, `customFields`, `profileFields` | Which columns to fill and which LinkedIn details to collect |
| `stages[]` | `{key, label, status, detail, startedAt, endedAt}`: what the progress bar shows |
| `tasks[]` | `{id, kind, domains[], jobId, status, attempts, progress, error, relaxed}`: units of work |
| `counts` | Running totals: discovered, scored, leadsFound, creditsUsed, leadsShort… |
| `leaseUntil` | Lock so only one `advance()` works on the run at a time |
| `queuedLeads` | Domains the user asked leads for while the run was busy |
| `batches`, `discoverState`, `discoverExhausted`, `discoverTotal` | Pagination for discovery (generate) |
| `leadsBlocked`, `leadRetryAt`, `leadRetries` | Handling for the lead provider's daily limit |

### `BuildAccount`: one per company in the list
`runId, domain, name, source (uploaded | from_leads | discovered), input{}, enriched{}, estimated{}, score, passed, confidence, reason, excluded (reason or ""), leadSearched, addedToTal, premiumCharged[]`

### `BuildLead`: one per person in the list
`runId, key, accountDomain, source (uploaded | found), input{}, enriched{}, matchedTier`

**Value precedence when a cell is displayed:** `input` (the user's sheet) → `enriched` (found by Harvin) → `estimated` (best guess).

### Where results end up in the workspace
- `ProjectAccount` / workspace leads, through `mergeAccounts` / `mergeLeads` (analyse and fill stages)
- `TalAccount` as `state: "candidate"` with a score and priority (score stage)
- `TalAccount` as `state: "active"` when the user clicks **Add to Target List**

---

## 5. API reference: `/api/data-building/builds`

Every request carries `actor` (the user's email): in the query string for GET, in the body for POST. The server resolves it with `sdrIdentity(actor)` into `{companyId, projectIds, head}`. If the user has no company, the response is **403**. If a run belongs to another company or project, the response is **404**.

### 5.1 GET endpoints (`?view=…`)

| `view` | Used by | Returns | Side effects |
|---|---|---|---|
| `context` | Wizard, Company Profile | `{ context, company:{name,domain}, projects, head }` | none |
| `health` | Wizard | `{ ok, busy, limits }` from leadgen `/health` | none |
| `list` | Lists tab | `{ runs: RunOut[] }` (latest 20) | none |
| `run&id=` | BuildView progress (polls every 5s) | `{ run: RunOut }` | **Calls `advance(id)`** if the run is queued or running |
| `ranked&id=` | BuildPick (polls every 4s) | `{ run, items:[{domain,name,score,passed,confidence,reason,industry,employees,location,searched,…}] }`, sorted by score | none |
| `results&id=` | Results table | `{ run, counts, coverage, accountFields, leadFields, items, total, page, pages }` | none |
| `results&id=&all=1` | "Select all" | `{ items:[{domain,leads}], total }` | none |
| `results&id=&format=csv` | Export accounts | CSV file | **Charges 1 credit per account**; 402 if the balance is too low |
| `leads&id=` | Leads tab | Paginated leads | none |
| `leads&id=&format=csv` | Export leads | CSV with only leads that have a revealed email or phone | none |

`results` query parameters:
- `q`: search text
- `page`, `per`: paging, 10–100 rows per page
- `filter`: one of `all`, `strong`/`fit`, `medium`, `low`, `not_relevant`, `review`, `excluded`, `pending`, `leads`, `filled:<field>`
- `f`: column filters as JSON, e.g. `[{"key":"industry","value":"retail"},{"key":"has_leads","value":"yes"}]` (up to 20)

Fit buckets: **Strong** means `passed = true`. **Medium** is not passed with a score of 40 or more, or not scored yet. **Low** is not passed with a score below 40.

### 5.2 POST endpoints (`{ actor, action, … }`)

#### `action: "saveContext"`: save the Company Profile
```json
{ "actor": "...", "action": "saveContext",
  "context": { "overview": "...", "products": "...", "won": "...", "lost": "...", "clients": "...", "dnc": "...",
               "leadTargets": "...", "topTitles": "...", "seniority": "...", "leadRegions": "...", "leadAvoid": "...", "pitch": "..." } }
```
`overview` is required. The profile is upserted into `BuildContext` (one per company). **A list cannot be created without it.**

#### `action: "create"`: create a list (the main call)

Generate request:
```json
{
  "actor": "...", "action": "create", "journey": "generate",
  "scoring": true, "leadMode": "selected", "profileId": "icp_xxx or empty",
  "icp": { "name": "", "customerProfile": "", "industries": ["Retail"], "locations": ["India"],
           "sizeMin": 50, "sizeMax": 1000, "revenueMin": null, "revenueMax": null,
           "mauMin": null, "mauMax": null, "technologies": [], "fundingStages": [],
           "businessModel": "B2C", "titles": [], "leadLocations": [], "leadsPerAccount": 5 },
  "fields": { "accounts": ["...default fields", "category", "mau"], "leads": [] },
  "profileFields": { "leads": [], "accounts": [] }
}
```

Enrich request:
```json
{
  "actor": "...", "action": "create", "journey": "enrich",
  "scoring": true, "profileId": "icp_xxx", "leadMode": "all | selected | none",
  "icp": { "titles": ["CEO", "CTO"], "leadLocations": ["IN"], "leadsPerAccount": 5 },
  "accounts": [ { "company_name": "Acme", "domain": "acme.com", "industry": "" } ],
  "leads":    [ { "full_name": "Jane Doe", "email": "", "company_domain": "acme.com", "job_title": "CEO" } ],
  "uploads":  { "accounts": { "fileName": "acme.csv", "mapping": {...}, "missing": ["Industry"] }, "leads": null },
  "fields":   { "accounts": ["industry", "employee_count"], "leads": ["email", "linkedin_url"] },
  "customFields": [ { "label": "Uses Shopify?" } ],
  "leadCustomFields": [],
  "profileFields": { "leads": ["headline"], "accounts": ["followers"] }
}
```
Columns are mapped in the browser (`column-mapper.tsx`), so the server receives rows that already use canonical keys.

Server steps, in order:

| # | Step | Failure response |
|---|---|---|
| 1 | Resolve identity. A head user gets a pool project (`ensurePoolProject`). | 403 / 400 "workspace isn't set up" |
| 2 | Normalise the ICP. In enrich mode with scoring on, the saved `IcpProfile` overrides the ICP fields. | 400 "Choose the ICP…" / "ICP no longer exists" |
| 3 | **Generate:** require at least one industry. **Premium credit gate:** `sum(price of selected premium fields) × 1000` must be ≤ the wallet balance. | 400 / **402 `{code:"insufficient_credits", need, balance}`** |
| 4 | Lead titles are required unless leads aren't searched now (`none` / generate `selected`). | 400 |
| 5 | Load `BuildContext`; `overview` is required. | 400 "Fill in your customer profile first" |
| 6 | Clean rows: caps of 5,000 accounts and 10,000 leads; normalise domains; deduplicate; count invalid rows and duplicates. | 400 if nothing is uploaded (enrich) |
| 7 | Link or create the `IcpProfile`: reuse `profileId`, or a profile with the same name, or create a new one (**costs 1 credit**). | 402 if out of credits |
| 8 | Insert the `BuildRun` (`status: queued`, stages from `stagesFor(journey)`), then `BuildAccount` / `BuildLead` rows in batches of 500. | — |
| 9 | Log activity and call `runOnce("build:<id>", advance)` to start immediately. | — |

Response: `{ "ok": true, "id": "bld_…", "estimateMinutes": 12 }`

#### Follow-up actions (all take `id`)

| Action | Body extras | What it does | Response |
|---|---|---|---|
| `findLeads` | `domains[]` (≤ 2000), optional `lead:{titles, leadLocations, leadsPerAccount, profileFields}` | Saves the lead settings on the run, then `requestLeads()`. If the run is busy, the domains go into `queuedLeads`. Otherwise stages from `find_leads` onward are reset and `leads` tasks are queued. Requires a balance of at least 0.5. | `{ ok, queued, message }` / 402 |
| `findMore` | — | Generate only, when the run is idle and discovery isn't exhausted: adds a `fresh` task and resets stages from `discover` | `{ ok, batch, message }` |
| `cancel` | — | Sets the run to `status: draft` (the work so far is kept) | `{ ok }` |
| `resume` | — | For `draft`, `error` or `cancelled` runs: resets stages from the first unfinished one and resets failed or running tasks | `{ ok, message }` |
| `collectProfiles` | — | Re-runs `enrich_leads` to read LinkedIn profiles through Blitz | `{ ok, message }` |
| `addToTal` | `domains[]` or `all:true` (strong-fit accounts only) | Upserts `TalAccount` with `state: active`, sets `BuildAccount.addedToTal`, invalidates the SDR book | `{ ok, added, alreadyIn, leads, message }` |

### 5.3 Related calls on `/api/data-building`
- `GET ?view=profiles`: saved ICPs plus a workspace summary. Used by the wizard's ICP dropdown.
- `POST {action:"saveProfile", profile}`: creates or updates an ICP. Requires a name, industries and locations. A new profile **costs 1 credit**.

---

## 6. The background engine

### 6.1 What triggers `advance(runId)`
1. **The worker**: `startBuildWorker()` runs every **5 seconds**. Each tick reopens lead searches that were paused and are now due, then calls `advance()` on up to 5 queued or running runs, oldest first.
2. **The create call**: `runOnce` after the run is inserted.
3. **UI polling**: `GET ?view=run`.
4. **Follow-up POSTs**: `findLeads`, `findMore`, `resume`, `collectProfiles`.

Two locks keep this safe:
- **In-process**: `runOnce(key, ttl)` stops the same key from running twice at once, or again within the TTL.
- **Across processes**: `findOneAndUpdate` with `leaseUntil < now` takes a **90-second lease**, which is released in `finally`.

### 6.2 What one `advance()` call does
```
take lease ──▶ merge queuedLeads into "leads" tasks
           ──▶ status queued → running
           ──▶ stage = first stage that is pending or running
                  none left → finish()
           ──▶ do ONE unit of work for that stage
           ──▶ save stages, tasks, counts ──▶ release lease
```
If anything throws, the running stage becomes `error` and the run becomes `draft` with the message "click Resume to carry on".

### 6.3 Stages

**Generate:** `company → criteria → discover → extras → find_leads → enrich_leads → exclusions → score → prepare`
**Enrich:** `analyse → enrich_accounts → extras → find_leads → enrich_leads → fill → score → prepare`

| Stage | Task kinds it runs | What it does |
|---|---|---|
| `analyse` (enrich) | — | Merges uploaded accounts and leads into the workspace, creates accounts from lead domains (`source: from_leads`), and **queues every task**: `score` (first chunk 25, then 200), `mau`, `extras` (5), `linkedin` (lead LinkedIn gaps), `lead_extras`, `emails` (8) |
| `company` (generate) | — | Marked done; the Company Profile is fed into the prompts |
| `criteria` (generate) | — | Queues the first `fresh` (discover) task |
| `discover` | `fresh` | Discovers matching companies in batches |
| `enrich_accounts` | `score` | Scores and enriches uploaded accounts |
| `extras` | `mau`, `extras`, `lead_extras` | Premium and custom columns |
| `find_leads` | `leads` | Applies exclusions first, then queues lead tasks. Skipped when `leadMode` is `selected` (until the user picks accounts) or `none`. |
| `enrich_leads` | `linkedin`, `emails`, `profiles`, `company_profiles` | Fills lead gaps and reads LinkedIn profiles |
| `exclusions` (generate) | — | Marks current clients, DNC, your own company, workspace DNC/junk, and exclusion-list rules |
| `fill` (enrich) | — | Merges enriched values back into workspace accounts and leads |
| `score` | — | (Generate runs `fill` here.) `recordScores()` upserts `TalAccount` candidates with score, status and priority, and writes the score to `ProjectAccount` |
| `prepare` | — | `finish()`: final counts, `done` or `partial`, user-facing message, activity log |

A stage with task kinds stays `running` while any task of those kinds is `pending` or `running`. Each `advance()` processes **one** task.

### 6.4 External job cycle (`stepTask`)

```
task.pending ──affordable()?──no──▶ done (error="credits")
      │yes
      ▼
taskBody() builds {flow, body} ──▶ POST {LEADGEN}/flows/<flow> ──202 {job_id}──▶ task.running (jobId stored)
                                                                       │
          later ticks: GET {LEADGEN}/jobs/<jobId> ──processing──▶ save progress_message, wait
                                                  ──404──────────▶ restart the task (max 3 attempts)
                                                  ──finished─────▶ GET /jobs/<jobId>/results
                                                                       │
                                                         applyResults() ──▶ task.done
```
Tasks that run in-process (`extras`, `lead_extras`, `emails`, `profiles`, `company_profiles`) execute straight away inside `advance()` and retry up to 3 times.

---

## 7. External APIs

### 7.1 Leadgen service (`src/lib/enterprise/leadgen.ts`)
Base URL: `LEADGEN_API_URL` (Cloud Run, `/api/v1`). Auth header: `X-API-Key: LEADGEN_API_KEY`. Timeout: 25s (60s for results).

| Endpoint | Task kind | Request body (main fields) |
|---|---|---|
| `POST /flows/discover` | `fresh` | ICP body (`company_name`, `customer_profile`, `target_industry`, `headcount_min/max`, `funding_stage`, `pain_points`), `company_countries`, `limit` (25 first, then 1000), `min_score: 60`, `exclude_domains` (accounts already found by lists with the same ICP, up to 50k), `state` (pagination cursor) |
| `POST /flows/score-and-leads` | `score` | ICP body + `role_groups`, `companies[{company_name,domain}]`, `min_score: 60`, `find_leads`, `enrich: true`, `limits` |
| `POST /flows/leads` | `leads` | `companies[]`, `personas` (from the ranked titles, with LLM fallback titles), `region`, `limits.max_people_per_company` |
| `POST /flows/leads` (relaxed) | `leads` with `relaxed` | Senior titles only (Chief, Founder, Director, VP…), at most 3 people per company. Runs automatically for accounts where the first search kept nobody. |
| `POST /flows/leads` (match) | `linkedin` | `role_groups: "MATCH: <titles from the sheet>"`, used to find LinkedIn URLs for uploaded leads |
| `POST /flows/mau` | `mau` | `companies[{company_name, domain, employees}]` → monthly visits |
| `GET /jobs/:id` | all | `{status: processing \| success \| partial \| error, progress_message}` |
| `GET /jobs/:id/results` | all | `{results[], companies[], summary{companies_found, total_matches, exhausted, discover_state}}` |
| `GET /health` | wizard | `{status, busy, limits}` |

What the runner does with each company in a result:
- **Score fields** (`score`, `passed_threshold`, `confidence`, `reason`) are written to the `BuildAccount`.
- **Firmographics** (industry, category, employee_count, location, LinkedIn, revenue…) go into `enriched` or `estimated`.
- **`contacts[]`** are filtered by title match and seniority, then saved as `BuildLead` rows with `source: found`.
- **`contact_status: "api_error"`** means the provider hit its daily limit. The account isn't marked as searched, and the run is flagged `leadsBlocked`.

### 7.2 Blitz (`src/lib/enterprise/blitz.ts`)
Base URL: `https://api.blitz-api.ai/v2`. Key: `BLITZ_API_KEY` (the feature is turned off if the key is missing).
- `blitzPerson(linkedinUrl)` → `/enrichment/person`: lead profile fields and photo
- `blitzCompany(domain, linkedinUrl)`: company profile fields and annual revenue

These run 10 at a time in `profiles` / `company_profiles` tasks, and 5 at a time for revenue in `extras`.

### 7.3 Claude Haiku with web search (`llm()` in `src/lib/onboarding/llm.ts`)
`askResearch()` researches custom and premium columns (store count, funding stage…) in groups of 5 accounts, and lead custom fields (`lead_extras`). It returns `{results:[{id, values}]}`; values like null, unknown or N/A are ignored.

### 7.4 Other in-process enrichment
- `scanSingleUrl(domain)`: detects the technologies a website uses (45s timeout per domain)
- `reveal({kind:"email"})`: email finder for uploaded leads without an email; credits are charged per email found

---

## 8. Credits

| What | Cost | Where it's charged | If the balance runs out |
|---|---|---|---|
| New ICP profile | 1 | `create` / `saveProfile` | 402 |
| Starting a generate list with premium criteria | Check only: balance ≥ price × 1000 | `create` | 402 `insufficient_credits` |
| Each new found lead | 0.5 | `addFoundLeads` → `spendUpTo` | Extra leads are dropped; counted in `counts.leadsShort` |
| Premium value found (category 1, business_type 1, mau 1, store_count 2, funding_stage 2) | Per account, per value | `chargePremium` after each batch | Values you can't afford are deleted; counted in `counts.premiumShort` |
| Email found (enrich) | 1–3 | `reveal()` | Email tasks stop; counted in `creditsShort` |
| Account CSV export | 1 per account | `GET results&format=csv` | 402 |
| Accounts discovered or scored | free | — | — |

Before a `leads` or `mau` task starts, `affordable()` checks the balance and skips the task if it's too low. `finish()` then turns any shortfall into a message the user sees.

---

## 9. End-to-end sequence: generate journey

```
User                    UI (wizard / view)                 API route                       Runner / externals
 │  New list ─────────▶ GET view=context, profiles, health ─▶ read BuildContext, IcpProfile, leadgen /health
 │  Fill ICP, Start ──▶ POST action=create ───────────────▶ validate, credit gate, upsert ICP,
 │                                                          insert BuildRun(queued) ─────────▶ runOnce(advance)
 │                      ◀──────────── { id } ──────────────
 │                      GET view=ranked (every 4s) ───────▶ ranked accounts so far
 │                                                                                    worker 5s: advance()
 │                                                                                     company ✓ → criteria ✓
 │                                                                                     discover: POST /flows/discover
 │                                                                                       poll /jobs/:id → /results
 │                                                                                       upsert BuildAccount, charge premium
 │                                                                                       next batch until exhausted (≤10)
 │                                                                                     extras: /flows/mau, Haiku, Blitz
 │                                                                                     find_leads: skipped (selected)
 │                                                                                     … exclusions → score → prepare (done)
 │  Pick accounts,
 │  set titles ───────▶ POST action=findLeads ─────────────▶ save titles; requestLeads ─────▶ reset stages from find_leads
 │                                                                                     find_leads: POST /flows/leads
 │                                                                                       → leads saved (0.5 cr each)
 │                                                                                       → relaxed senior fallback
 │                                                                                     enrich_leads: Blitz profiles
 │                                                                                     exclusions → score → prepare
 │                      GET view=run (every 5s) ──────────▶ progress (+ advance)
 │                      GET view=results / leads ─────────▶ tables, filters
 │  Add to Target List▶ POST action=addToTal ──────────────▶ TalAccount state=active
```

## 10. End-to-end sequence: enrich journey

```
Upload sheet → map columns in the browser → POST create (rows included)
  → analyse: merge into the workspace, queue score/mau/extras/linkedin/emails tasks
  → enrich_accounts: /flows/score-and-leads per chunk of 200 (the first chunk is 25 so results show quickly)
  → extras: MAU, tech scan, Blitz revenue, Haiku research
  → find_leads: exclusions, then /flows/leads for up to 400 accounts (strong fits only if scoring is on)
  → enrich_leads: LinkedIn match for uploaded leads, email reveal, Blitz profiles
  → fill → score (TalAccount candidates) → prepare
```

---

## 11. Reliability and failure handling

| Situation | What happens |
|---|---|
| Server restart mid-run | The run stays `running` in Mongo, and the next worker tick picks it up. A job id the leadgen service no longer knows (404) restarts the task. |
| Leadgen service down | The task shows "Waiting for the enrichment service" and keeps polling. Starting a job fails after 3 attempts, which marks the task as `error`. |
| Some jobs failed | The run finishes as `partial` with "N steps could not finish". |
| Exception inside `advance()` | The run becomes `draft`, and the user can click **Resume**. |
| Lead provider daily limit | `find_leads` is set to `paused` and `leadRetryAt` to now + 1h. The worker reopens it automatically, up to 36 times. |
| User asks for leads while the run is busy | The domains are stored in `queuedLeads` and merged into tasks on the next `advance()`. |
| Two triggers at once | The in-process `runOnce` guard and the 90-second Mongo lease stop the same run being advanced twice at once. |

## 12. Limits

| Constant | Value |
|---|---|
| Upload caps | 5,000 accounts, 10,000 leads |
| Task chunk size | 200 domains (first chunk 25); research 5; emails 8; profiles 20 |
| Discover batch | First batch 25, then 1,000; max 10 batches |
| Minimum score to pass | 60 |
| Accounts that get a lead search | 400 (enrich), 1,000 (generate) |
| People per company | Default 5, max 10 |
| `findLeads` domains per call | 2,000 |
| Worker | Every 5s, 5 runs per tick, run one after another in each Node process |

## 13. Known quirks worth knowing
- **`TaskSchema.kind` is out of date.** The enum in `build-run.ts` lists `score, leads, fresh, linkedin, extras, lead_extras, emails`, but the runner also creates `mau`, `profiles` and `company_profiles` tasks. This works today only because the runner writes tasks with `updateOne` / `$set`, and Mongoose doesn't run validators on updates. Add the missing kinds if validators are ever turned on.
- **`fill()` runs inside the `score` stage in generate**, because generate has no separate `fill` stage.
- **The worker handles runs one after another.** One slow `advance()` (for example a 90s MAU call) delays the other runs in the same tick.
