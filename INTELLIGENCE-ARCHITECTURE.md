# Account Intelligence — Architecture

> **What it does:** for a client's accounts (companies), detect **buyer-intent signals** from the news — **funding, hiring, bulk hiring, expansion, layoffs** — turn them into a single **0-100 signal score** using **per-client, editable weights**, rank the accounts, and feed the highest-signal ones into Smartlead campaigns. Goal: target companies that are *in motion* → higher reply / positive-reply rates.

> Stack: SerpAPI (news) → Claude Haiku (extraction) → rule-based scoring → MongoDB → Accounts/Intelligence UI → Smartlead. Lives inside the larger app (see `ARCHITECTURE.md`).

---

## 1. The big picture

```
                          ┌──────────────────────────  ACCOUNT INTELLIGENCE  ──────────────────────────┐
                          │                                                                            │
  client's accounts  ───► │  ┌── PHASE A: EXTRACT (slow · external APIs · runs on refresh) ──────────┐ │
  (ProjectAccount,        │  │                                                                       │ │
   ~5k companies)         │  │   for each account (company + domain):                                │ │
                          │  │                                                                       │ │
                          │  │     ① SerpAPI Google News ──► recent articles (title + snippet)        │ │
                          │  │        src/lib/news-search.ts          stored in  ► AccountNews        │ │
                          │  │                   │                                                    │ │
                          │  │                   ▼                                                    │ │
                          │  │     ② Claude Haiku  ──► STRUCTURED signals FOR THIS COMPANY ONLY        │ │
                          │  │        extractSignalsViaClaude()   { funding, hiring, bulkHiring,      │ │
                          │  │        (ignores news about other       expansion, firing }            │ │
                          │  │         companies in the article)      each: present? strength?       │ │
                          │  │                   │                          evidence?                 │ │
                          │  │                   ▼                                                    │ │
                          │  │     ③ store on the account ► ProjectAccount.signals  (+ signalScore)   │ │
                          │  └───────────────────────────────────────────────────────────────────────┘ │
                          │                              │                                              │
                          │                              ▼                                              │
                          │  ┌── PHASE B: SCORE (instant · DB-only · runs on every weight change) ────┐ │
                          │  │                                                                       │ │
                          │  │     signalScore = Σ(weight × strength) / Σ(positive weights) × 100     │ │
                          │  │                          ▲                                            │ │
                          │  │     per-client WEIGHTS ──┘   Project.signalWeights  (editable)         │ │
                          │  │     funding 30 · hiring 20 · bulkHiring 25 · expansion 15 · firing −10 │ │
                          │  └───────────────────────────────────────────────────────────────────────┘ │
                          │                              │                                              │
                          └──────────────────────────────┼──────────────────────────────────────────────┘
                                                         ▼
                  ┌───────────────────────────────────────────────────────────────────────────┐
                  │  Accounts tab / Intelligence tab  ──  ranked by signalScore                 │
                  │  • weight sliders (Save & re-rank = instant)                                │
                  │  • signal badges + evidence per account                                     │
                  │  • filter: Funded / Hiring / Bulk Hiring / Expanding / Layoffs              │
                  └───────────────────────────────────────────────────────────────────────────┘
                                                         │  select high-signal accounts
                                                         ▼
                                    /api/accounts/add-to-campaign ──► Smartlead campaign
```

---

## 2. The key design — EXTRACT vs SCORE are separate

This is the most important idea, and what makes the weights feel instant:

| | **Phase A — EXTRACT** | **Phase B — SCORE** |
|---|---|---|
| **What** | News → structured signals | Signals × weights → 0-100 score |
| **Cost** | Expensive (SerpAPI + Claude per account) | Free (pure arithmetic in Mongo) |
| **When** | On **Refresh signals** (occasionally) | On **every weight change** (instantly) |
| **Code** | `extractProjectSignals(projectId, {domains})` | `rescoreProjectSignals(projectId, weights)` |
| **Writes** | `ProjectAccount.signals` (+ initial score) | `ProjectAccount.signalScore` only |

So when you drag a weight slider and hit **Save**, the system **re-ranks all accounts in milliseconds** from the *already-extracted* signals — it never re-calls SerpAPI or Claude. Re-fetching the news is a deliberate, separate action.

---

## 3. Signals & where each comes from

| Signal | Source of truth | How it's detected |
|---|---|---|
| **Funding** | News | Claude reads "raised $X / Series _ / investment" *about this company* |
| **Hiring** | News | "actively hiring / new roles / appointments" |
| **Bulk hiring** | News | hiring **many** (10+) roles at once / "hiring spree" |
| **Expansion** | News | new market / office / product launch / M&A |
| **Layoffs (firing)** | News | "layoffs / workforce cuts / restructuring" |

**Why Claude, not keywords:** a Google-News article about *"Flabs"* might quote *"Meta laid off 10,000"*. Keyword matching falsely tags Flabs with a layoff. Claude is told to credit a signal **only if the news is specifically about the target company**, which removed those false positives in testing (Flyrobo correctly scored 53; the noise dropped to 0). If `ANTHROPIC_API_KEY` is absent, it falls back to keyword rules (`extractSignalsFromNews`).

Each detected signal carries: `{ detected, strength (0-1), recencyDays, count, evidence[] }`.

---

## 4. Scoring math

```
For each signal k:   w_k = client weight        s_k = signal strength (0..1, 0 if absent)

   raw      = Σ ( w_k · s_k )                 ← layoffs weight can be negative → subtracts
   maxPos   = Σ ( w_k  where w_k > 0 )         ← denominator: every positive signal at full strength
   score    = clamp( raw / maxPos · 100 , 0 , 100 )
```

- A perfect account (all positively-weighted signals at full strength) ≈ **100**.
- An account whose only signal is layoffs (negative weight) clamps to **0**.
- **Weights are per-client** (`Project.signalWeights`) because "good" is subjective: layoffs may be a *buy* signal if you sell cost-cutting tools (positive weight) or a *red flag* otherwise (negative). Editable any time.

---

## 5. Data model

```
Project
  signalWeights : { funding, hiring, bulkHiring, expansion, firing }   // per-client, editable

ProjectAccount                                  (one per company per client)
  domain, company, …                            // existing
  signals : {                                   // ← Phase A output
    funding:   { detected, strength, recencyDays, count, evidence[] },
    hiring:    { … }, bulkHiring: { … }, expansion: { … }, firing: { … }
  }
  signalScore         : 0..100                  // ← Phase B output   (indexed: {projectId, signalScore})
  signalsRefreshedAt  : Date

AccountNews                                     (raw news cache, per company)
  projectId, domain, company, items[ {title, url, snippet, publishedAt, category} ], fetchedAt
```

---

## 6. API & UI

| Endpoint | Method | Role |
|---|---|---|
| `/api/accounts/intelligence` | POST | Phase A — fetch news (SerpAPI) for ≤40 accounts/call + Claude-extract + score |
| `/api/accounts/signal-weights` | GET | read a client's weights (+ defaults) |
| `/api/accounts/signal-weights` | PUT | save weights → **Phase B re-score** (instant) |
| `/api/accounts/page` | GET | ranked accounts: `sort=signal_score_desc`, `signal=<key|any>` filter, returns `signalScore` + `signals` |
| `/api/accounts/add-to-campaign` | POST | push selected high-signal accounts → Smartlead |

**UI:** `src/components/client/account-signals.tsx` — the **Signal Scoring panel** at the top of the Account Intelligence tab: weight sliders (Save & re-rank), a **Refresh signals** button, and the accounts ranked by score with signal badges + evidence + a per-signal filter.

---

## 7. Where it runs (fit with the scaled app)

- **News + extraction (Phase A)** are external-API heavy. The `/api/accounts/intelligence` POST is **capped at 40 accounts/request** so it fits the request budget; the UI calls it in batches. (Bulk enrichment of all ~5k is a natural future move onto the **worker** as a background job, like the inbox sync — see `ARCHITECTURE.md` §3.)
- **Scoring + ranking (Phase B + reads)** are plain Mongo queries served by any **web instance**, sorted by the `{projectId, signalScore}` index — fast and stateless.
- Keys live in **Secret Manager** (`SERPAPI_API_KEY`, `ANTHROPIC_API_KEY`, `TAVILY_API_KEY`).

---

## 8. Cost & scale

| Item | Per account | 5k accounts (one full pass) |
|---|---|---|
| SerpAPI Google News | 1 search | ~5k searches (needs a paid SerpAPI plan) |
| Claude Haiku extraction | ~$0.001 | ~$5 |
| Scoring / re-rank | $0 | $0 (instant, any number of times) |

**Cost controls:** incremental (skip accounts refreshed within a TTL), tiered (enrich the highest-fit / client-selected accounts first), and **weights are free to change forever** because they never re-extract. Many small companies legitimately return *no news* → score 0 (the system does not fabricate signals).

---

## 9. Limitations & next levers

- **Hiring volume** is news-only today (weakest of the five). A structured job-posting/headcount source (e.g. CoreSignal) would make hiring/bulk-hiring/layoffs ground-truth instead of news-derived.
- **Tavily** (already integrated) can be added as a richer retriever than SerpAPI snippets, or to confirm an ambiguous signal.
- **Background worker job** for full-project enrichment (no per-request 40-cap), with a durable queue + progress — the same pattern as the inbox sync.
- **Recency decay** on news-derived signals (Claude currently returns a flat strength; SerpAPI dates can feed a half-life as in `account-signals.ts`).

---

### File map
`src/lib/news-search.ts` (SerpAPI) · `src/lib/account-signals.ts` (signals + Claude extractor + scoring) · `src/lib/account-signals-store.ts` (extract vs rescore) · `src/lib/models/project-account.ts` / `project.ts` (storage + weights) · `src/app/api/accounts/{intelligence,signal-weights,page}/route.ts` · `src/components/client/account-signals.tsx` (UI).
