# Lead Generation API v1: Integration Guide

This service turns a client's ideal customer profile (ICP) into ranked prospect companies with decision-maker contacts. This guide covers everything needed to call it from the main website or its backend.

- **Base URL:** `http://<host>:5000/api/v1` (locally: `http://localhost:5000/api/v1`)
- **Format:** JSON in and out, except CSV uploads (multipart) and CSV downloads.
- **Auth:** `X-API-Key` header on every route except `/health`.
- **Ready-made requests:** the Bruno collection in [`bruno/`](../bruno). Open it in Bruno, pick the `local` environment, and set `apiKey`.

---

## Contents

1. [The three flows at a glance](#1-the-three-flows-at-a-glance)
2. [Quick start](#2-quick-start)
3. [Authentication](#3-authentication)
4. [How jobs work](#4-how-jobs-work)
5. [Recommended integration](#5-recommended-integration)
6. [Request fields](#6-request-fields)
7. [Flow endpoints](#7-flow-endpoints)
8. [Job endpoints](#8-job-endpoints)
9. [Per-layer endpoints](#9-per-layer-endpoints)
10. [Utility endpoints](#10-utility-endpoints)
11. [Upload file formats](#11-upload-file-formats)
12. [Result reference](#12-result-reference)
13. [Errors](#13-errors)
14. [Cost and timing](#14-cost-and-timing)
15. [Limits and known constraints](#15-limits-and-known-constraints)
16. [Running the service](#16-running-the-service)

---

## 1. The three flows at a glance

| Flow | Endpoint | Input | What happens | Use it when |
|---|---|---|---|---|
| **(a) Fresh search** | `POST /flows/fresh-search` | ICP + target roles | Keywords (Gemini) → company search (Blitz) → ICP scoring (Gemini) → contacts (Blitz) | The client has no list yet; find companies from scratch |
| **(b) Score + leads** | `POST /flows/score-and-leads` | CSV of `company_name, domain` + ICP + roles | Every company is scored against the ICP, and contacts are found at the best ones | The client has a list and wants it ranked, plus contacts at the good fits |
| **(c) Leads only** | `POST /flows/leads` | CSV of `company_name, domain, company_linkedin_url` + roles | Contacts found at every company; no scoring | The client already chose the companies |

All three run as **background jobs**. The request returns `202` with a `job_id` straight away, and you poll for the result. See [§4](#4-how-jobs-work).

Each pipeline layer is also exposed on its own as a **synchronous** endpoint (`/layers/*`, [§9](#9-per-layer-endpoints)). Use these to build custom flows or to debug.

```
            ┌──────────── /flows/fresh-search ────────────┐
ICP ──► L1 keywords ──► L2 companies ──► L3 score ──► L4 contacts ──► results / CSV
         /layers/        /layers/          /layers/      /layers/
         keywords        companies         score         leads
                                  ▲                ▲
              /flows/score-and-leads (CSV) ┘       │
                                 /flows/leads (CSV) ┘
```

---

## 2. Quick start

```bash
BASE=http://localhost:5000/api/v1
KEY=your-api-key

# 1. Is it up, and are the provider keys configured?
curl -s $BASE/health

# 2. Start a leads-only job from a CSV
curl -s -X POST $BASE/flows/leads \
  -H "X-API-Key: $KEY" \
  -F file=@docs/samples/leads_upload_sample.csv \
  -F "target_titles=CFO, VP Finance, Head of Finance"
# → 202 {"job_id": "20261013_163407_08a465", "links": {...}, ...}

# 3. Poll until status != "processing"
curl -s -H "X-API-Key: $KEY" $BASE/jobs/20261013_163407_08a465

# 4. Fetch the results as JSON...
curl -s -H "X-API-Key: $KEY" $BASE/jobs/20261013_163407_08a465/results
# ...or as a CSV file
curl -s -H "X-API-Key: $KEY" -OJ $BASE/jobs/20261013_163407_08a465/download
```

---

## 3. Authentication

Send the shared secret on every request:

```
X-API-Key: <LEADGEN_API_KEY>
```

- The key is set on the server with the `LEADGEN_API_KEY` environment variable. Ask the backend owner for it.
- A missing or wrong key returns `401` with `{"error": {"code": "unauthorized", ...}}`.
- `GET /health` needs no key.
- **Never expose the key in browser code.** Call this API from your backend, or through a server-side proxy (see [§5](#5-recommended-integration)).
- If the server runs without `LEADGEN_API_KEY`, auth is off. That is for local development only, and `/health` reports `"auth_enabled": false`.

---

## 4. How jobs work

A flow takes from a few seconds (leads-only, cached) to about 2-3 minutes (fresh search), so flows run in the background:

```
POST /flows/...            → 202 {job_id, status: "processing", links}
GET  /jobs/{job_id}        → {status: "processing", progress_message: "Scoring 12 companies..."}
        … poll every 3-5 s …
GET  /jobs/{job_id}        → {status: "success" | "partial" | "error", ...}
GET  /jobs/{job_id}/results   → full result JSON
GET  /jobs/{job_id}/download  → CSV
```

**Job status values**

| `status` | Meaning | What to do |
|---|---|---|
| `processing` | Queued or running. `progress_message` says which step. | Keep polling |
| `success` | Finished normally. `results` may still be empty, e.g. when no company passed the score threshold; `message` explains. | Show results |
| `partial` | A later step failed. `results` holds what earlier steps produced, e.g. scores without contacts. `errors` says what failed. | Show results with a warning |
| `error` | Nothing usable was produced. `message` and `errors` explain why. | Show the error |

**Important behaviour**

- **One job runs at a time.** Jobs started while another is running wait in the queue: they stay `processing` with `progress_message: "Queued"`. Polling shows when they start.
- **Jobs are stored in memory.** They are lost if the server restarts, and only the latest 200 are kept. Save the results on your side once a job finishes.
- A job's `layers` (`GET /jobs/{id}/layers`) show each step's raw output as soon as that step finishes. This is useful for progress UIs and debugging.

---

## 5. Recommended integration

1. **Call this API from your backend**, with the key held in your server config. If the browser needs to talk to it directly, add a thin proxy route. Set `CORS_ORIGINS` on this service to your site's origin.
2. **Starting a job:** `POST` the flow and store the `job_id` against your own campaign or record.
3. **Progress:** poll `GET /jobs/{job_id}` every 3-5 s, showing `progress_message` and `summary` counts. Stop polling when `status` is no longer `processing`.
   - Use an overall timeout of about 10 minutes.
   - Ignore a temporary `404` only if this service restarted. In that case the job is gone and must be resubmitted.
4. **Saving results:** fetch `GET /jobs/{job_id}/results` once and persist it. Offer `GET /jobs/{job_id}/download` for CSV export, or build your own export from the JSON.
5. **CSV uploads:** you can forward the user's file as-is (multipart field `file`), or parse it yourself and send a JSON `companies` array. Both follow the same rules ([§11](#11-upload-file-formats)). Validation errors come back immediately (`400`), before any job is created. Show `error.message` to the user.
6. **Controlling cost:** pass `limits` ([§6.3](#63-limits-optional-cost-controls)) on every flow. The server caps every limit at its configured maximum.
7. **Show the user what was skipped:** the `202` response of an upload flow includes an `input` report (`rows_read`, `companies`, `skipped[]`, `warnings[]`).

**Browser example (through your proxy):**

```js
async function runLeadsJob(file, titles) {
  const form = new FormData();
  form.append("file", file);                       // <input type="file"> value
  form.append("target_titles", titles.join(", "));

  const start = await fetch("/proxy/lead-gen/api/v1/flows/leads", { method: "POST", body: form });
  const started = await start.json();
  if (start.status !== 202) throw new Error(started.error.message);

  let job;
  do {
    await new Promise((r) => setTimeout(r, 4000));
    job = await (await fetch(`/proxy/lead-gen${started.links.status}`)).json();
    console.log(job.progress_message);
  } while (job.status === "processing");

  return (await fetch(`/proxy/lead-gen${started.links.results}`)).json();
}
```

---

## 6. Request fields

These field groups are shared by several endpoints.

### 6.1 ICP fields (the client's ideal customer profile)

Used by: fresh search, score + leads, `/layers/keywords`, `/layers/companies`, `/layers/score`.

| Field | Type | Required | Notes |
|---|---|---|---|
| `company_name` | string | ✔ | The client company, e.g. `"Orbo"`. Also names the CSV download. |
| `customer_profile` | string | ✔ | Who the client sells to, in plain words. This is the main scoring input. |
| `target_industry` | list or comma string | ✔ | e.g. `["Beauty", "Personal Care"]` |
| `headcount_min`, `headcount_max` | int | | Target company size. `min` must be ≤ `max`. |
| `funding_stage` | list or comma string | | e.g. `["Series A", "Series B"]` |
| `pain_points` | string | | Problems the client solves; improves scoring. |
| `product_description`, `product_segment` | string | | Optional; default to `customer_profile`. |
| `region` | string | | e.g. `"IN, United States"` or `"Worldwide"` (the default). Two-letter country codes or common country names. |
| `mau_min`, `mau_max` | int | | Keep only companies whose monthly site visits fall in this range. **Needs the MAU scraper service running** (see [§15](#15-limits-and-known-constraints)). Leave these out unless it is. |

In multipart requests every field is text: write lists comma-separated, e.g. `target_industry=Beauty, Personal Care`.

### 6.2 Targeting fields (who to find at each company)

Used by every flow that finds contacts, and by `/layers/leads`. Send **either** `target_titles` **or** `role_groups`.

| Field | Type | Notes |
|---|---|---|
| `target_titles` | list or comma string | e.g. `["CMO", "Head of Ecommerce"]`. Titles are matched against built-in groups (CEO, CTO, CMO, sales, finance, …), and a leadership fallback (founders, MDs) fills any empty slots. Best for common roles. |
| `role_groups` | text or list | Exact roles in priority order. **One group per line** (or `;`), titles in a group separated by commas, with an optional `NAME:` prefix. Example: `"FINANCE: CFO, VP Finance\nPROCUREMENT: Head of Procurement"`. A JSON list of lines, or a list of title lists, also works. No leadership fallback. |
| `exclude_titles` | list or comma string | Titles to never return, e.g. `"Intern, Assistant"`. **Applies only with `role_groups`.** |
| `region` | string | Where contacts must be located (same format as above). **Applies only with `role_groups`.** |

### 6.3 `limits` (optional cost controls)

An object, or a JSON string in multipart forms. Every key is optional. The server **lowers** any value above its configured cap, and `GET /health` shows the caps.

| Key | Default cap | Applies to | Effect |
|---|---|---|---|
| `max_keywords` | 2 | fresh search | Keywords searched (one Blitz search each) |
| `max_results_per_keyword` | 25 | fresh search | Companies returned per keyword (**1 Blitz record each**) |
| `max_companies_to_score` | 50 | fresh search | Companies sent to scoring |
| `min_score` | 60 | fresh search, score + leads | ICP score (0-100) needed to get contacts. May be raised or lowered. |
| `max_companies_for_leads` | 15 | fresh search, score + leads | Top companies sent to contact search. `0` means score only. |
| `max_people_per_company` | 3 | all flows | Contacts returned per company |

Example: `"limits": {"max_keywords": 1, "max_companies_for_leads": 5, "max_people_per_company": 2}`

---

## 7. Flow endpoints

All flows return `202 Accepted` on success:

```json
{
  "job_id": "20261013_163407_08a465",
  "type": "score_and_leads",
  "status": "processing",
  "links": {
    "status":   "/api/v1/jobs/20261013_163407_08a465",
    "results":  "/api/v1/jobs/20261013_163407_08a465/results",
    "layers":   "/api/v1/jobs/20261013_163407_08a465/layers",
    "download": "/api/v1/jobs/20261013_163407_08a465/download"
  },
  "input": { "rows_read": 4, "companies": 3, "skipped": [{"row": 5, "reason": "duplicate of an earlier row (acme.com)"}], "skipped_count": 1, "warnings": [] }
}
```

`input` is present only for the upload flows. Input is validated before the job is created, so bad requests fail fast with `400` ([§13](#13-errors)).

### 7.1 `POST /flows/fresh-search`: flow (a)

**Body (JSON):** ICP fields ([§6.1](#61-icp-fields-the-clients-ideal-customer-profile)), targeting ([§6.2](#62-targeting-fields-who-to-find-at-each-company)), and optional `limits`.

```json
{
  "company_name": "Orbo",
  "customer_profile": "AI beauty tech: virtual try-on and skin analysis for D2C skincare and cosmetics brands",
  "target_industry": ["Beauty", "Personal Care", "Cosmetics"],
  "headcount_min": 20,
  "headcount_max": 500,
  "funding_stage": ["Series A", "Series B"],
  "pain_points": "low conversion and high returns on product pages",
  "target_titles": ["CMO", "Head of Ecommerce", "Head of Growth"],
  "limits": { "max_keywords": 1, "max_companies_for_leads": 5 }
}
```

**Result:** companies that scored at least `min_score`, best first, up to `max_companies_for_leads`, each with contacts. `keywords` lists the keywords searched. If Blitz finds no companies, the search falls back to Google (SerpAPI) automatically.

### 7.2 `POST /flows/score-and-leads`: flow (b)

**Body, option 1: `multipart/form-data`**

| Part | Notes |
|---|---|
| `file` | CSV with `company_name, domain` ([§11](#11-upload-file-formats)) |
| ICP fields | as text fields |
| `target_titles` / `role_groups` / `exclude_titles` | as text fields |
| `min_score` | optional int, shorthand for `limits.min_score` |
| `find_leads` | optional `true`/`false` (default `true`). `false` only scores, and then targeting isn't required. |
| `enrich` | optional `true`/`false` (default `true`). Crawls each company's site before scoring. Slower, but gives much better scores for lesser-known companies. |
| `limits` | optional JSON string |

```bash
curl -X POST $BASE/flows/score-and-leads -H "X-API-Key: $KEY" \
  -F file=@docs/samples/score_upload_sample.csv \
  -F company_name=Orbo \
  -F "customer_profile=AI beauty tech for D2C skincare brands" \
  -F "target_industry=Beauty, Personal Care" \
  -F "target_titles=CMO, Head of Ecommerce" \
  -F min_score=60 \
  -F 'limits={"max_companies_for_leads": 5}'
```

**Body, option 2: JSON**: the same fields plus `"companies": [{"company_name": "Mamaearth", "domain": "mamaearth.in"}, ...]`.

**Result:** **every uploaded company**, sorted by score (best first), each with `score`, `reason` and `passed_threshold`.
- Companies that passed and fall within the top `max_companies_for_leads` have contacts.
- All others have `contact_status: "not_searched"`.
- A company Gemini couldn't score comes last, with `score: null`.

### 7.3 `POST /flows/leads`: flow (c)

**Body, option 1: `multipart/form-data`**

| Part | Notes |
|---|---|
| `file` | CSV with `company_name, domain, company_linkedin_url` ([§11](#11-upload-file-formats)) |
| `target_titles` / `role_groups` / `exclude_titles` / `region` | text fields |
| `label` | optional; names the job and the CSV download (defaults to the file name) |
| `limits` | optional JSON string; only `max_people_per_company` applies |

**Body, option 2: JSON**

```json
{
  "label": "Fintech list",
  "companies": [
    { "company_name": "Ramp", "domain": "ramp.com", "company_linkedin_url": "https://www.linkedin.com/company/ramp" },
    { "company_name": "Brex", "domain": "brex.com" }
  ],
  "target_titles": ["CFO", "VP Finance"],
  "limits": { "max_people_per_company": 2 }
}
```

**Result:** every company in upload order, with contacts. Supplying `company_linkedin_url` skips the domain-to-LinkedIn lookup, which saves a Blitz credit and avoids wrong matches. `linkedin_source` shows which was used. Every company in the file is searched, so the file size drives the cost ([§14](#14-cost-and-timing)).

---

## 8. Job endpoints

### `GET /jobs/{job_id}`: status (poll this)

```json
{
  "job_id": "20261013_163407_08a465",
  "type": "score_and_leads",
  "label": "Orbo",
  "status": "processing",
  "progress_message": "Finding contacts at the top 2 companies...",
  "summary": { "companies_uploaded": 3, "companies_scored": 3, "companies_passed": 2, "total_contacts": 0, "timings": {"layer3": 4.2}, "limits": {"...": "..."} },
  "error": null,
  "created_at": "2026-10-13T16:34:07",
  "finished_at": null,
  "links": { "...": "..." }
}
```

`type` is `fresh_search`, `score_and_leads` or `leads`. The `summary` counts fill in as steps finish ([§12.3](#123-summary-fields)).

### `GET /jobs/{job_id}/results`: full result

- `202` with `{job_id, status, progress_message}` while running.
- `200` once finished, **whatever the job status**. Check `status` in the body.

```json
{
  "job_id": "20261013_163407_08a465",
  "type": "score_and_leads",
  "status": "success",
  "message": "Scored 3 companies; found 4 contacts at 2",
  "summary": { "...": "see §12.3" },
  "keywords": [],
  "results": [
    {
      "rank": 1,
      "company_name": "Mamaearth",
      "domain": "mamaearth.in",
      "score": 88,
      "confidence": "high",
      "reason": "D2C skincare brand, Series D, strong online sales",
      "industry_fit": "yes",
      "size_fit": "yes",
      "decision_maker_fit": "yes",
      "passed_threshold": true,
      "company_linkedin": "https://www.linkedin.com/company/mamaearth",
      "linkedin_source": "lookup",
      "monthly_visits": null,
      "contact_status": "found",
      "contacts": [
        { "name": "Jane Doe", "title": "Chief Marketing Officer", "linkedin_url": "https://www.linkedin.com/in/janedoe", "matched_tier": "CMO" }
      ]
    },
    {
      "rank": 3,
      "company_name": "Ramp",
      "domain": "ramp.com",
      "score": 12,
      "passed_threshold": false,
      "contact_status": "not_searched",
      "contacts": [],
      "...": "..."
    }
  ],
  "errors": []
}
```

### `GET /jobs/{job_id}/layers`: raw step output

`{job_id, status, layers}`. `layers` can contain:
- `input`: the upload report
- `layer1`: profile and keywords
- `layer2`: companies found
- `layer3`: scored
- `layer4`: raw contact search

It is available mid-run. The format is internal and may change, so use it for debugging and progress UIs, not as a stable contract.

### `GET /jobs/{job_id}/download`: CSV

- Returns `text/csv` (UTF-8 with BOM, so it opens correctly in Excel), as `attachment; filename=leads_<label>_<YYYYMMDD>.csv`.
- **One row per contact.** A company with no contacts still gets one row with empty contact columns.
- Columns: `rank, company_name, domain, score, confidence, passed_threshold, reason, company_linkedin, monthly_visits, contact_status, contact_name, contact_title, contact_linkedin, matched_tier`. `passed_threshold` is `yes`/`no`.
- Returns `409 job_not_finished` while running, and `409 no_results` if the job produced nothing.
- Browser clients: `Content-Disposition` is exposed via CORS, so the file name can be read.

### `GET /jobs?limit=50`: recent jobs

`{"jobs": [{job_id, type, label, status, progress_message, created_at, finished_at}, ...]}`, newest first.

---

## 9. Per-layer endpoints

These run **synchronously**: the HTTP response arrives when the step is done. They take smaller inputs than the flows.

- `/layers/companies`, `/layers/score` and `/layers/leads` return **`409 busy`** (with a `Retry-After: 30` header) while a job is running, because they share state with it. Retry later.
- `/layers/keywords` is never blocked.

### `POST /layers/keywords`: Layer 1

**Body:** ICP fields. **Returns** `{profile, keywords: [...~25], count}`. About 5-15 s. Returns `502 upstream_error` if Gemini produced nothing (e.g. a bad `GEMINI_API_KEY`).

### `POST /layers/companies`: Layer 2

**Body:** ICP fields plus:
- `keywords`: list or comma string. If omitted, keywords are generated from the ICP first.
- `max_keywords`: optional.
- `max_results_per_keyword`: optional.

**Returns** `{provider: "blitz" | "serpapi", keywords_searched, companies: [{company_name, domain, url, company_linkedin, industry, employees, hq, content_preview, ...}], count}`.

### `POST /layers/score`: Layer 3

**Body:** ICP fields plus:
- `companies`: at most 50, `[{company_name, domain}]`.
- `min_score`: optional, default 60.
- `enrich`: optional. **The default here is `false`**, to keep the request fast.

**Returns** `{results: [...every company, scored, best first, with passed_threshold], summary: {companies, scored, passed, min_score, enriched}, input}`.

### `POST /layers/leads`: Layer 4

**Body:**
- `companies`: at most 10, `[{company_name, domain, company_linkedin_url}]`. Each needs a domain or a LinkedIn URL.
- Targeting fields.
- `max_people_per_company`: optional.

**Returns** `{results: [...with contacts], summary: {companies, with_contacts, total_contacts, linkedin_supplied}, input}`.

---

## 10. Utility endpoints

### `GET /health` (no key)

```json
{
  "status": "ok",
  "version": "1.0",
  "auth_enabled": true,
  "keys_configured": { "gemini": true, "serpapi": true, "blitz": true },
  "busy": false,
  "limits": {
    "max_keywords": 2, "max_results_per_keyword": 25, "max_companies_to_score": 50,
    "max_companies_for_leads": 15, "max_people_per_company": 3, "min_score": 60,
    "max_upload_rows": 200, "max_upload_bytes": 2097152,
    "max_sync_score_companies": 50, "max_sync_leads_companies": 10
  }
}
```

`busy: true` means a job is running: new jobs will queue, and the per-layer endpoints return `409`.

### `GET /templates/score-upload.csv`, `GET /templates/leads-upload.csv`

These download example upload files with the right headers. Offer them to users as "download template".

---

## 11. Upload file formats

Both uploads are **CSV files with a header row**:
- encoded in UTF-8; "CSV UTF-8" from Excel and Google Sheets works, with or without a BOM
- comma-separated; `;` and tab separators are detected automatically
- **at most 200 companies and 2 MB**

**Column matching:**
- Header names are matched case-insensitively, and spaces or hyphens count as underscores, so `Company Name` = `company_name`.
- The aliases below are accepted.
- Extra columns are ignored.

### Score + leads upload (flow b)

| Column | Required | Aliases |
|---|---|---|
| `company_name` | no (derived from the domain if blank) | `company`, `name` |
| `domain` | **yes** | `website`, `url`, `company_domain`, `company_website` |

```csv
company_name,domain
Mamaearth,mamaearth.in
Plum,plumgoodness.com
Ramp,ramp.com
```

### Leads upload (flow c)

| Column | Required | Aliases |
|---|---|---|
| `company_name` | no | `company`, `name` |
| `domain` | one of `domain` / `company_linkedin_url` per row | `website`, `url`, … |
| `company_linkedin_url` | one of `domain` / `company_linkedin_url` per row | `company_linkedin`, `linkedin_url`, `linkedin` |

```csv
company_name,domain,company_linkedin_url
Ramp,ramp.com,https://www.linkedin.com/company/ramp
Brex,brex.com,
Mercury,mercury.com,https://www.linkedin.com/company/mercuryhq
```

### Cleaning rules (applied to CSVs and JSON `companies` arrays alike)

- **Domains are normalized:** `https://www.Acme.com/about` → `acme.com`. A value without a dot is invalid.
- **LinkedIn URLs must be company pages** (`linkedin.com/company/<slug>`) and are normalized to `https://www.linkedin.com/company/<slug>`.
  - Any other URL (e.g. a personal `/in/` profile) is ignored with a **warning**, and the domain is looked up instead.
- These rows are **skipped**, with the row number and reason in `input.skipped`:
  - empty rows
  - invalid domains
  - rows with neither a domain nor a valid LinkedIn URL
  - duplicates (same domain or same LinkedIn URL)
- The upload is **rejected** (`400 invalid_upload`) if:
  - the file is empty
  - it isn't UTF-8
  - it has no domain column (and no LinkedIn column, for leads uploads)
  - no usable rows remain
  - it has more than 200 companies

Files over 2 MB get `413 payload_too_large`.

Sample files: [`docs/samples/`](samples).

---

## 12. Result reference

### 12.1 Company result fields

| Field | Type | Notes |
|---|---|---|
| `rank` | int | 1 = best (score flows) or upload order (leads flow) |
| `company_name`, `domain` | string | |
| `score` | int 0-100, or null | ICP fit. `null` = not scored (leads flow, or Gemini skipped it) |
| `confidence` | `high` / `medium` / `low` / null | How sure the scorer is |
| `reason` | string | One-line justification of the score |
| `industry_fit`, `size_fit` | `yes` / `no` / null | |
| `decision_maker_fit` | `yes` / `maybe` / `no` / null | |
| `passed_threshold` | bool or null | `score >= min_score` (score + leads flow) |
| `company_linkedin` | string or null | The company's LinkedIn page |
| `linkedin_source` | `input` / `lookup` / null | Whether the URL came from the request or a lookup |
| `monthly_visits` | int or null | Only when the MAU filter ran |
| `contact_status` | see below | |
| `contacts` | list | At most `max_people_per_company` |

### 12.2 `contact_status` and contact fields

| `contact_status` | Meaning |
|---|---|
| `found` | Contacts returned |
| `no_contacts` | Company found on LinkedIn, but nobody matched the target roles |
| `company_not_found` | No LinkedIn company page for this domain (or no domain/URL given) |
| `api_error` | The Blitz call failed (network, or out of credits). If every company has this, the job is `partial`. |
| `not_searched` | Not sent to contact search (below `min_score`, beyond `max_companies_for_leads`, or `find_leads: false`) |

Each contact is `{name, title, linkedin_url, matched_tier}`. `matched_tier` is the role group that matched, e.g. `CMO`, `FINANCE` or your `role_groups` name.

### 12.3 Summary fields

| Field | Flows | Meaning |
|---|---|---|
| `keywords_generated`, `keywords_searched` | a | Layer 1 counts |
| `companies_found` | a, c | Companies found by search (a), or companies whose LinkedIn page was resolved (c) |
| `companies_uploaded` | b, c | Usable companies in the upload |
| `companies_scored` | a, b | Companies kept after scoring (a), or with a score (b) |
| `companies_passed` | b | Companies at or above `min_score` |
| `linkedin_supplied` | c | Companies uploaded with a LinkedIn URL |
| `total_contacts` | all | Contacts returned |
| `duration_seconds`, `timings` | all | Total time, and seconds per step (`layer1`…`layer4`, `mau_filter`) |
| `limits` | all | The effective limits used |
| `mau_filter` | a, b | Present only if the MAU range was applied |

---

## 13. Errors

Every error from `/api/v1` has the same shape:

```json
{ "error": { "code": "validation_error", "message": "Missing required field(s): customer_profile, target_industry", "details": { "missing": ["customer_profile", "target_industry"] } } }
```

| HTTP | `code` | When |
|---|---|---|
| 400 | `validation_error` | Missing or invalid field. `details.field` or `details.missing` names it. |
| 400 | `invalid_upload` | The CSV can't be used. `message` says why and the header it expects. |
| 401 | `unauthorized` | Missing or wrong `X-API-Key` |
| 404 | `job_not_found` | Unknown job id (or the server restarted) |
| 404 | `not_found` | Unknown route or template |
| 405 | `method_not_allowed` | Wrong HTTP method |
| 409 | `busy` | Per-layer endpoint called while a job runs. Retry after `Retry-After` seconds. |
| 409 | `job_not_finished` | Download requested while the job is running |
| 409 | `no_results` | Download requested for a job with no results |
| 413 | `payload_too_large` | Request over 2 MB |
| 500 | `job_start_failed` / `internal_error` | Server problem; the logs have details |
| 502 | `upstream_error` | Gemini returned nothing (`/layers/keywords`, `/layers/companies`) |

A job that fails **while running** is not an HTTP error. The job's `status` becomes `error` or `partial`, with `message` and `errors: [{layer, error}]`.

---

## 14. Cost and timing

Three providers are paid per call:
- **Gemini:** cheap, used for keywords and scoring.
- **Blitz:** credits; each returned record costs one.
- **SerpAPI:** used only as a fallback.

| Step | Calls | Typical time |
|---|---|---|
| Keywords (L1) | ~3 Gemini calls | 5-15 s |
| Company search (L2) | 1 Blitz search per keyword, **1 record per company returned** (`max_results_per_keyword`) | 5-20 s |
| Scoring (L3) | 1 Gemini call per 10 companies; `enrich` adds ~2 page loads per company | 5-10 s per 10 companies (+~5 s per 5 companies when enriching) |
| Contacts (L4) | Per company: 1 record for the LinkedIn lookup (**free if `company_linkedin_url` was given**), plus up to ~3-5 records for people | ~2-5 s per company |

Lookups and people searches are **cached on the server**. Re-running the same companies with the same roles costs nothing.

Rough per-job cost with the default limits:
- **Fresh search:** about 6 Gemini calls, up to 50 company records, then up to 15 × ~4 contact records.
- **Score + leads, 100-row file:** 10 Gemini calls, plus contacts for the top 15 companies only.
- **Leads, 100-row file:** about 300-500 Blitz records. Every row is searched.

---

## 15. Limits and known constraints

- **One job at a time.** Later jobs queue. A large leads upload can delay jobs behind it.
- **In-memory jobs.** A restart loses all jobs, and only the latest 200 are kept. Persist results on your side.
- **Uploads:** at most 200 companies and 2 MB per request. `/layers/score` takes at most 50 companies and `/layers/leads` at most 10.
- **`region` and `exclude_titles` only affect contacts when `role_groups` is used.** `target_titles` searches worldwide with built-in exclusions.
- **At most 3 contacts per company** (the server cap on `max_people_per_company`).
- **The MAU filter (`mau_min` / `mau_max`) needs a separate scraper service** at `http://localhost:8000` (`DemoConfig.MAU_SCRAPER_URL`). If it's down, the job ends `partial` with scores but no contacts.
- **`enrich` needs crawl4ai's browser installed** on the server (`crawl4ai-setup`). If crawling fails, scoring still runs on name and domain alone.

---

## 16. Running the service

```bash
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
crawl4ai-setup                 # one-time: installs the browser used by `enrich`
cp .env.example .env           # then fill in the keys
python -m src.main_app         # serves on FLASK_HOST:FLASK_PORT (default 127.0.0.1:5000)
```

| Env var | Purpose |
|---|---|
| `GEMINI_API_KEY`, `BLITZ_API_KEY`, `SERP_API_KEY` | Provider keys |
| `LEADGEN_API_KEY` | The `X-API-Key` callers must send (empty = auth off) |
| `CORS_ORIGINS` | Comma-separated browser origins allowed (empty = any) |
| `FLASK_HOST`, `FLASK_PORT`, `FLASK_DEBUG` | Server bind address, port, and debug mode |

Server-side caps live in [`src/config.py`](../src/config.py) (`DemoConfig`). Offline tests: `pytest -q` (no API keys or credits needed).
