# Data Building: external APIs

This document covers only the **third-party services Harvin calls while building a list**: what each one is used for, the exact endpoints, request and response shapes, when in the list's lifecycle it is called, and how failures are handled.

All of these calls are made **server-side** from the background runner (`src/lib/enterprise/build-runner.ts`). The browser never talks to them directly.

---

## 1. Overview

| # | Service | What it does for us | Client file | Auth (env) | Call style |
|---|---|---|---|---|---|
| 1 | **Leadgen API** (our own service on Cloud Run) | Discover companies, score them against the ICP, find people, MAU | `src/lib/enterprise/leadgen.ts` | `LEADGEN_API_URL`, `LEADGEN_API_KEY` | **Async job**: start → poll → results |
| 2 | **Blitz API** | LinkedIn person and company profiles, revenue, emails, phones | `src/lib/enterprise/blitz.ts`, `reveal.ts` | `BLITZ_API_KEY` | Sync request/response |
| 3 | **Anthropic (Claude)** | Web research for premium/custom columns, alternative job titles | `src/lib/onboarding/llm.ts` | `ANTHROPIC_API_KEY` | Sync request/response |
| 4 | **Pipecorn** | Email finder (second layer) | `src/lib/enterprise/pipecorn.ts` | `PIPECORN_API_KEY` | Async: start → poll |
| 5 | **SignalHire** | Email finder (last layer) | `src/lib/enterprise/signalhire.ts` | `SIGNALHIRE_API_KEY` | Sync |
| 6 | **Company websites** (tech scan) | Detect the technologies a site uses | `src/lib/techscan/` | none | Sync HTTP fetch of the site |

Every service is **optional except Leadgen**. If a key is missing, that feature is skipped quietly (`blitzReady()`, `pipecornReady()`, `signalhireReady()`, `isLlmLive()`), and the list still finishes with whatever the other services returned.

### Which service runs at which stage

```
GENERATE                                     ENRICH
company ─ (none)                             analyse ─ (none; only queues tasks)
criteria ─ (none)                            enrich_accounts ─ Leadgen /flows/score-and-leads
discover ─ Leadgen /flows/discover           extras ─ Leadgen /flows/mau, tech scan, Blitz, Claude
extras ─ Leadgen /flows/mau, tech scan,      find_leads ─ Leadgen /flows/leads (+ Claude title fallbacks)
         Blitz, Claude                       enrich_leads ─ Leadgen /flows/leads (LinkedIn match),
find_leads ─ Leadgen /flows/leads                           Blitz / Pipecorn / SignalHire (emails),
             (+ Claude title fallbacks)                     Blitz profiles
enrich_leads ─ Blitz profiles                fill, score, prepare ─ (none, database only)
exclusions, score, prepare ─ (none)
```

---

## 2. Leadgen API (main engine)

**Base URL:** `LEADGEN_API_URL` (default `https://leadgen-api-…asia-south1.run.app/api/v1`)
**Headers:** `Content-Type: application/json`, `X-API-Key: <LEADGEN_API_KEY>`
**Timeouts:** 25s per call, 60s for `/results`, 90s for `/layers/mau`

### 2.1 The async job cycle

Every flow is a **long-running job**. Harvin never waits on it inside one HTTP request. Instead, each 5-second tick of the background worker moves the job one step:

```
Tick 1:  POST /flows/<flow>  ─────────────▶  202 { job_id }
         task.jobId = job_id, task.status = "running"

Tick 2…n: GET /jobs/<job_id> ─────────────▶  { status: "processing", progress_message }
          (the progress message is shown in the UI stage detail)

Tick n+1: GET /jobs/<job_id> ─────────────▶  { status: "success" | "partial" | "error" }
          GET /jobs/<job_id>/results ──────▶  { results[], companies[], summary{}, errors[] }
          applyResults() → MongoDB, task.status = "done"
```

| Response | What Harvin does |
|---|---|
| `POST /flows/*` is not 202 or has no `job_id` | Keeps the task `pending` and retries on the next tick; after **3 attempts** the task is set to `error` |
| `GET /jobs/:id` → **404** | The service restarted and lost the job: clear the `jobId` and start again (max 3 attempts) |
| `GET /jobs/:id` network error | "Waiting for the enrichment service"; keep polling |
| Job `status: "error"` | Task becomes `error`; the list finishes as `partial` |
| Job `status: "partial"` | Results are applied and the errors are logged on the run |

### 2.2 Endpoints

#### `POST /flows/discover`: find companies that match the ICP (generate)

Called in the **discover** stage. It runs as a series of batches: the first returns 25 accounts so results appear quickly, then 1,000 per batch, up to 10 batches.

```json
{
  "company_name": "<our company name>",
  "customer_profile": "<ICP description + About us + What we sell + won customers + titles + pitch + tech + business model + revenue/MAU/store ranges>",
  "target_industry": ["Retail", "D2C"],
  "headcount_min": 50, "headcount_max": 1000,
  "funding_stage": ["Series A"],
  "pain_points": "Avoid companies like the deals we lost: … People who never convert: …",
  "company_countries": ["India"],
  "limit": 25,
  "min_score": 60,
  "exclude_domains": ["<domains already found by earlier lists for this ICP, up to 50k>"],
  "state": { "...": "pagination cursor from the previous batch" }
}
```

Response (`/results`):
```json
{
  "status": "success",
  "summary": { "companies_found": 812, "total_matches": 4300, "exhausted": false, "discover_state": { } },
  "results":   [ LeadgenCompany ],
  "companies": [ LeadgenCompany ]
}
```

What Harvin does with it:
- Each company is upserted as a `BuildAccount` with `source: "discovered"`. Marketplace and social domains (google, linkedin, amazon, myshopify…) are dropped.
- `discover_state` is saved and sent back in the next batch to continue where it left off.
- If the result isn't `exhausted` and fewer than 10 batches have run, another discover task is queued.
- Newly found accounts get `mau` and `extras` tasks (section 3–4).

#### `POST /flows/score-and-leads`: score uploaded accounts (enrich)

Called in the **enrich_accounts** stage, with 200 domains per task (25 in the first).

```json
{
  "company_name": "...", "customer_profile": "...", "target_industry": ["..."],
  "role_groups": "P1_CEO: CEO\nP2_CTO: CTO",
  "region": "India",
  "companies": [ { "company_name": "Acme", "domain": "acme.com" } ],
  "min_score": 60,
  "find_leads": false,
  "enrich": true,
  "limits": { "max_companies_for_leads": 15, "max_people_per_company": 5 }
}
```
`find_leads` is true only when `leadMode` is empty. Normally leads are found later through `/flows/leads`.

#### `POST /flows/leads`: find people at accounts

This endpoint is used in **three ways**:

**a) Main lead search** (`find_leads` stage, 200 domains per task)
```json
{
  "label": "<list name>",
  "companies": [ { "company_name": "Acme", "domain": "acme.com", "company_linkedin_url": "…" } ],
  "personas": [
    { "name": "P1_CEO", "titles": ["CEO"], "fallback": ["[Managing Director]", "[Founder]"], "fallback_relaxed": false },
    { "name": "P2_HEAD_OF_GROWTH", "titles": ["Head of Growth"], "fallback": ["[VP Marketing]"], "fallback_relaxed": false },
    { "name": "LEADERSHIP", "titles": ["CEO", "Founder", "Managing Director", "Owner", "President"], "fallback": [], "fallback_relaxed": false }
  ],
  "region": "IN, AE",
  "limits": { "max_people_per_company": 5 }
}
```
- Personas follow the user's title order: P1 is searched first.
- The `fallback` titles come from Claude (section 4.2) and are cached on the run as `icp.fallbacks`.
- A `LEADERSHIP` persona is added automatically if the user didn't list those titles.

**b) Relaxed second pass:** for accounts where the main search kept nobody
```json
{ "label": "<list> wider", "companies": [...],
  "personas": [ { "name": "SENIOR", "titles": ["Chief","Founder","Owner","Managing Director","Director","Head","Vice President","VP","General Manager","President","Partner"], "fallback": [], "fallback_relaxed": true } ],
  "limits": { "max_people_per_company": 3 } }
```
Only people whose title is senior and not junior are kept (assistant, intern and similar titles are filtered out).

**c) LinkedIn match for uploaded leads** (`enrich_leads` stage, enrich only)
```json
{ "label": "<list> LinkedIn", "companies": [...], "role_groups": "MATCH: CEO, CTO, Head of Sales", "limits": { "max_people_per_company": 5 } }
```
Returned people are matched to uploaded leads **by normalised name and company**, and only the missing `linkedin_url` and `job_title` are filled.

Each result company carries `contacts[]`:
```json
{ "name": "Jane Doe", "title": "CEO", "linkedin_url": "…", "matched_tier": "P1_CEO", "persona_rank": 1, "match_type": "exact" }
```
A contact is kept if it matched a persona, matched a fallback title, or its title matches the user's titles. Kept contacts become `BuildLead` rows with `source: "found"` and are **charged 0.5 credit each**. If the wallet runs out, the remaining leads are dropped.

**Provider daily limit:** if a company comes back with `contact_status: "api_error"`, the account is not marked as searched and the run is flagged `leadsBlocked`. The stage is shown as **paused**, and the worker retries every hour, up to 36 times.

#### `POST /flows/mau`: monthly visits (premium column)

Called in the **extras** stage, with 200 accounts per task.
```json
{ "label": "<list> MAU", "companies": [ { "company_name": "Acme", "domain": "acme.com", "employees": "51-200" } ] }
```
The result's `monthly_visits` is stored as `estimated.mau = "1.2M monthly visits"` and **charged 1 credit per value found**.

#### `GET /health`
Called by the wizard before a list starts, through `GET /api/data-building/builds?view=health`. It returns `{ status, busy, limits }`, which the wizard uses to show "busy" or "not responding".

### 2.3 Result object (`LeadgenCompany`) → Harvin fields

| Leadgen field | Stored as | Notes |
|---|---|---|
| `score`, `passed_threshold`, `confidence`, `reason` | `score`, `passed`, `confidence`, `reason` | `passed` falls back to `score >= 60` |
| `industry`, `category`, `business_type`, `annual_revenue` | `enriched.*` | Never overwrites a value from the user's sheet |
| `employee_count`, `location` | `enriched.*` if `profile_estimated === false`, otherwise `estimated.*` | The UI shows estimated values as estimates |
| `company_linkedin` | `enriched.company_linkedin_url` | |
| `contact_status` | `contactStatus`, `leadSearched` | `api_error` means the provider limit was hit |
| `contacts[]` | `BuildLead` rows | See above |
| `monthly_visits` | `estimated.mau` | MAU flow only |

---

## 3. Blitz API (LinkedIn data)

**Base URL:** `https://api.blitz-api.ai/v2`
**Headers:** `x-api-key: <BLITZ_API_KEY>`
**Method:** every call is `POST` with a JSON body. Timeout is 20s (15s for email and phone).
**On failure:** any error returns `null`, and the field stays empty.

| Endpoint | Request | Used for | Called from |
|---|---|---|---|
| `/enrichment/domain-to-linkedin` | `{ "domain": "acme.com" }` | Find a company's LinkedIn URL when we only have a domain | `blitzCompany()` |
| `/enrichment/company` | `{ "company_linkedin_url": "…" }` | Company profile: about, industry, size, HQ, followers, founded year, specialties, **revenue range** | `blitzCompany()` |
| `/enrichment/person` | `{ "person_linkedin_url": "…" }` | Person profile: headline, location, current role start date, job change, previous company, education, skills, certifications, connections, photo | `blitzPerson()` |
| `/enrichment/email` | `{ "person_linkedin_url": "…" }` | Email finder (first layer) | `reveal()` |
| `/enrichment/phone` | `{ "person_linkedin_url": "…" }` | Phone finder (not used during list building) | `reveal()` |

When Blitz is called during a list:

| Stage / task | Call | Concurrency | Credits |
|---|---|---|---|
| `extras`: when the user asked for Annual Revenue | `blitzCompany` (domain-to-linkedin, then company) | 5 at a time | Included |
| `enrich_leads` → `company_profiles` (20 accounts per task) | `blitzCompany` | 10 at a time | Included ("Collect from LinkedIn") |
| `enrich_leads` → `profiles` (20 leads per task, leads that have a LinkedIn URL) | `blitzPerson` | 10 at a time | Included |
| `enrich_leads` → `emails` (enrich, upload is missing an email) | `/enrichment/email` through `reveal()` | 4 at a time | 1–3 per email found |

Only the fields the user ticked under **Collect from LinkedIn** (`profileFields`) are written, plus the photo. Existing values are never overwritten.

---

## 4. Anthropic (Claude)

**Endpoint:** `POST https://api.anthropic.com/v1/messages`
**Headers:** `x-api-key: <ANTHROPIC_API_KEY>`, `anthropic-version: 2023-06-01`
**Web search:** the `web_search_20250305` tool, with `max_uses = min(10, items × 2)`
**Models:** `haiku` = `claude-haiku-4-5-20251001`, `sonnet` = `claude-sonnet-4-6`

### 4.1 Column research (`extras` and `lead_extras` tasks)

Groups of **5 accounts** (or 5 leads) per task. The fields are split across two models:

| Fields | Model | Why |
|---|---|---|
| `store_count`, `funding_stage` | **Sonnet** | Harder facts that need more careful research |
| Custom columns the user added, and the other premium research fields | **Haiku** | Cheaper and faster |

Prompt shape:
```
system: You are a B2B company researcher… Use null when you can't find a value; never invent precise numbers.
user:   Fields:
          - store_count: Store Count (Number of the brand's own or franchised stores…)
          - x_uses_shopify: Uses Shopify?
        Companies: [{"domain":"acme.com","name":"Acme","industry":"Retail","country":"India"}]
        Return {"results":[{"domain":"...","values":{"<field>":"<value or null>"}}]}
```
The values are parsed from the last `{"results"` block in the reply. Empty answers such as null, unknown or n/a are dropped. Values found are stored as **`estimated.*`**, and premium values are charged per value found. Leads use the same pattern, with `{id, name, title, company, domain, linkedin}` for each person.

### 4.2 Alternative job titles (`fallbackTitles`)

Called **once per list**, the first time leads are searched.
```
model: haiku, no web search
user:  Titles: - Head of Growth - CTO
       Return {"<title>": ["alt 1", …]} with up to 6 alternatives per title
```
The result is cached on the run as `icp.fallbacks` and becomes the `fallback` list for each persona in `/flows/leads`.

If no Anthropic key is set, research is skipped (with the error "Research isn't available on this server") and personas are sent without fallbacks.

---

## 5. Email finding chain (Blitz → Pipecorn → SignalHire)

Used only in the **enrich** journey, for uploaded leads that have no email and the user asked for the Email column to be filled. Each lead goes through `reveal({ kind: "email" })` in `src/lib/enterprise/reveal.ts`:

```
1. RevealRecord already revealed for this contact? ──yes──▶ reuse it (0 credits)
2. Internal ContactDirectory has a usable email?   ──yes──▶ use it, charge credits
3. Marked "not found" recently?                     ──yes──▶ stop (0 credits)
4. Wallet below the estimated cost?                 ──yes──▶ no_credits (stop the email task)
5. Blitz  POST /enrichment/email                    ──found─▶ save to directory, charge
6. Pipecorn (if configured):
     hold the credits ─▶ POST /contacts/single_enrich ─▶ { enrichment_id }
     poll GET /contacts/<id> every 3s for up to 30s
        found      ─▶ revealed (credits kept)
        not_found  ─▶ try SignalHire ─▶ found? charge : refund the hold
        still pending after 30s ─▶ "pending"; settled later by the poller
7. SignalHire POST /api/v1/candidate/search (last layer) ──found─▶ charge; otherwise not_found
```

| Provider | Endpoint | Auth header | Input |
|---|---|---|---|
| Pipecorn | `POST https://app.pipecorn.com/api/v2/contacts/single_enrich`, `GET /contacts/:id` | `X-API-KEY` | `firstname, lastname, domain, company_name, linkedin_url, enrichment_type:["email"]` |
| SignalHire | `POST https://www.signalhire.com/api/v1/candidate/search` | API key from `SIGNALHIRE_API_KEY` | LinkedIn profile URL |

**Credits** are charged only when an email is found (1–3 depending on the person's seniority and company size, from `costOf`). Anything "not found" is refunded. The list runner counts `emailsFound`, `emailCredits` and `creditsShort`.

---

## 6. Tech scan (company websites)

Called in the **extras** stage when the user asked for the **Technologies** column. `scanSingleUrl(domain)` (`src/lib/techscan/`) fetches the company's own website and detects the technologies it uses. It runs on all accounts in the task at the same time, with a **45-second timeout per domain**. The results (up to 40 technology names) are stored in `enriched.technologies`. It costs no credits and needs no API key.

---

## 7. Credits tied to external calls

| External result | Cost | Charged when |
|---|---|---|
| Lead found by Leadgen `/flows/leads` (or discover/score) | 0.5 per new lead | After results are applied (`addFoundLeads`) |
| Premium value: category, business type, MAU (1); store count, funding stage (2) | Per account per value | After each batch (`chargePremium`) |
| Email found (Blitz / Pipecorn / SignalHire) | 1–3 | Only on success |
| Blitz LinkedIn profiles, Claude title fallbacks, tech scan, account scoring/discovery | Free | — |

Before a Leadgen `leads` or `mau` job starts, `affordable()` checks the wallet. **If the balance is too low, the external call is never made.**

---

## 8. Failure behaviour summary

| Service | Down or slow | Result |
|---|---|---|
| Leadgen | Retries 3×; restarts lost jobs; polling waits | Task `error` → list `partial` |
| Leadgen provider limit | `contact_status: api_error` | Stage `paused`, automatic retry every hour (max 36) |
| Blitz | Returns `null` | Field left empty; no error shown |
| Claude | Throws | Task retried up to 3× then `error`; other columns are unaffected |
| Pipecorn | Can't start the job | Refund, then fall back to SignalHire |
| SignalHire | Fails | Email marked "not found", 0 credits |
| Tech scan | 45s timeout | Technologies left empty |

## 9. Environment variables

| Variable | Required | Effect if missing |
|---|---|---|
| `LEADGEN_API_URL` | No (has a default) | — |
| `LEADGEN_API_KEY` | Yes in production | Calls are made without auth and will likely be rejected |
| `BLITZ_API_KEY` | No | No LinkedIn profiles, no Blitz revenue, Blitz email layer skipped |
| `ANTHROPIC_API_KEY` | No | No column research, no fallback titles |
| `PIPECORN_API_KEY` | No | Pipecorn email layer skipped |
| `SIGNALHIRE_API_KEY` | No | SignalHire email layer skipped |
| `BUILD_TEST_LIMITS` | No | JSON test caps, e.g. `{"discover_limit":10,"max_lead_accounts":5}` |
