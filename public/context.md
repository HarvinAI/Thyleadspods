# Company Keyword Enrichment — Context

> Portable reference for the rule-based keyword enrichment built for the master companies database (Data Harvest).
> Self-contained: another application can reimplement the method from this document alone.
> Method version: `KW_VERSION = 1` · Site text version: `SITE_V = 1` · Last updated: 2026-11-17

---

## 1. Goal

Company profiles from data providers (LinkedIn-style `about`, `industry`) often don't say what a company really
does or sells. This enrichment reads each company's **own homepage** and produces up to **15 strong keywords**
describing its products, services and markets — e.g. `razorpay.com → payment gateway, upi, netbanking, credit card`.

Constraints chosen deliberately:

- **Rule-based only** — no LLM, no per-company cost, deterministic, reproducible.
- **One HTTP request per company** — reuses the homepage download already made by the technology scanner.
- **Corpus-aware** — phrases that most companies use ("platform", "software") are down-weighted automatically.
- **Rebuildable** — intermediate scored candidates are stored, so final lists can be recomputed without refetching.

---

## 2. Pipeline overview

```
company.domain
   │
   ▼  1 GET https://<domain>  (3 s timeout, 3 redirects, browser User-Agent, https→http fallback on TLS errors)
full HTML
   │
   ├─► technology detection  (worker thread)           → company.tech
   └─► site-text extraction  (same worker thread)      → company.site      (~0.5–3 KB)
                                   │
                                   ▼  main thread, ~1 ms
                     candidate phrases + weights  (+ provider `specialties` / `about` / `industry`)
                                   │
                                   ▼  corpus document-frequency (keyword_df) → IDF
                           final keyword list (≤ 15)                       → company.keywords
```

If the site is **blocked / dead / parked / unreadable**, keywords are still built from the provider fields
(`specialties`, `about`, `industry`) so every company gets something.

---

## 3. Stage 1 — Site-text extraction

Only fields a company writes **to describe itself** are kept. Body copy, footers, scripts and styles are ignored.
Before reading the body, remove `<script> <style> <svg> <noscript> <template>` blocks (they are noise and slow
regexes down) and cap the body at ~1.5 MB. Decode HTML entities, strip tags, collapse whitespace.

| Field | Source | Cap |
|---|---|---|
| `title` | `<title>` | 200 chars |
| `description` | `<meta name="description">` | 400 chars |
| `ogTitle` | `og:title` | 400 |
| `ogDescription` | `og:description`, else `twitter:description` | 400 |
| `siteName` | `og:site_name` / `application-name` (used only to remove the company's own name) | 400 |
| `metaKeywords` | `<meta name="keywords">` split on `, ; \|` (items ≥ 3 chars) | 20 items |
| `lang` | `<html lang>` | 10 chars |
| `h1`, `h2`, `h3` | heading text (must contain a letter, ≥ 3 chars) | 5 / 15 / 15 items, 160 chars each |
| `nav` | `<a>` text inside `<nav>` and `<header>` blocks (3–50 chars, has a letter) | 40 items |
| `ldDescription` | JSON-LD `description` + `slogan` (all `application/ld+json` blocks, `@graph` and nested objects walked to depth 6) | 3 joined, 600 chars |
| `ldNames` | JSON-LD `name` of objects typed Product / Service / SoftwareApplication / Offer / Course | 15 |
| `ldTypes` | JSON-LD `@type` values, camelCase split (`FinancialProduct → Financial Product`) | 8 |
| `ldTopics` | JSON-LD `knowsAbout`, `keywords`, `serviceType`, `category`, `applicationCategory` (camelCase split) | 20 |
| `parked` | true if title/description/h1 or first 20 KB match parked-domain patterns ("domain for sale", "buy this domain", sedo, hugedomains, dan.com…) | — |

All lists are de-duplicated case-insensitively. Malformed JSON-LD is common — skip it silently.

**Cost measured:** 1–10 ms CPU per page (71 KB–2.8 MB pages); stored size 0.5–3 KB.

---

## 4. Stage 2 — Candidate phrases (per company)

### 4.1 Field weights (where a phrase appears = how much it describes the company)

| Field | Weight | Field | Weight |
|---|---|---|---|
| title | 3 | h1 | 3 |
| description | 3 | h2 | 2 |
| ldDescription | 3 | h3 | 1 |
| ldNames | 3 | nav | 1.5 |
| ldTopics | 3 | metaKeywords | 1.5 |
| specialties (provider) | 3 | about (provider) | 1.2 |
| ogDescription | 2.5 | industry (provider) | 1 |
| ogTitle | 2 | siteName | 0 (not scored) |

- **List fields** (items are already short phrases): `ldNames, ldTopics, metaKeywords, nav, specialties`.
  An item of **≤ 3 tokens** with no bad/break token and no stopword at either edge is taken **whole**
  (so "point of sale" survives). Otherwise it is split like a sentence.
- **Standalone fields** (a single word there is a real label, not a word lifted from a sentence):
  `title, h1, ldNames, ldTopics, metaKeywords, nav, specialties, industry`.
- `nav` items equal to a generic menu label (Appendix C) are dropped before scoring.
- Parked sites contribute no site fields.

### 4.2 Tokenisation

1. Lowercase. Tokens = `/[\p{L}\p{N}][\p{L}\p{N}+#.'’-]*/gu` (keeps `c++`, `node.js`, `b2b`).
2. Strip possessive `'s` and trailing `. ' -`.
3. A token still containing an apostrophe (contraction: we'll, don't) becomes a **phrase break**.
4. Hyphens: join when the first part is a known short prefix `e | m | b2 | i | x`
   (`e-commerce → ecommerce`, `e-learning → elearning`); otherwise keep the compound as one token
   (`usage-based`, `real-time`, `ai-powered`).

### 4.3 Splitting into phrases (RAKE-style)

- Split text into chunks at punctuation: `| • · , ; : ! ? ( ) [ ] { } " “ ” / \`, spaced dashes ` - – — `,
  sentence ends `. ` and ` & `.
- Inside a chunk, a **run** of tokens is broken at any token that is:
  - a **stopword** (Appendix A),
  - a **bad token**: length < 2 · no letter (`000+`, `24`) · adverb ending in `-ly` longer than 4 chars (except
    supply, family, italy, assembly, monopoly, anomaly, reply, apply, fly, jewelry, poultry, pharmacy, july) ·
    URL/TLD-ish (`http(s)`, `www`, `com`, `net`, `org`, `io`, `in`, `co`, anything ending `.com/.net/.org/.io/.in/.co/.ai/.dev/.app`) · contains `@`,
  - a **BREAK** word (Appendix B — marketing, web, filler verbs),
  - a token of the **company's own name** (tokens of provider name, `siteName`, and the domain label before the first dot).
- A run of **1–3 tokens** becomes a phrase.
- A run of **> 3 tokens** is a sentence fragment: only fields with weight ≥ 2.5 keep its **2-word windows**;
  other fields drop it.

### 4.4 Normalising each phrase

1. Singularise every token (rules below).
2. Trim **WEAK** nouns (Appendix B) and BREAK words from both edges
   (`payroll solution → payroll`, but `customer data platform` keeps "customer").
3. Drop the phrase if: empty · every token is generic or the company's name · any token repeats (`video video`) ·
   length < 3 or > 40 chars · equals the company's own name token.

**Singularisation:** leave tokens ≤ 3 chars and the KEEP_PLURAL list (Appendix D) unchanged; `-ies → -y` (len > 4);
`-sses/-shes/-ches/-xes` drop 2 chars; keep words ending `ss, us, is, ics, ous`; else drop a trailing `s`.

### 4.5 Scoring candidates

Per field, each distinct phrase counts once. For each phrase:

```
w_raw      = Σ weight(field)  over the fields it appears in
fields     = number of distinct fields it appears in
multiword  = 1.25 if ≥ 2 words else 1
w          = w_raw × multiword × (1 + 0.15 × (fields − 1))       (rounded to 2 decimals)
```

**Single-word evidence rule:** a one-word phrase is kept only if it appears in **≥ 2 fields** or in at least
one **standalone field**. (Removes words lifted from sentences: "matter", "outcome", "secure".)

Keep the top **40** by `w` as `candidates: [{ p, w }]`. Also record `sources`: `"site"` if site text was used,
`"blitz"` (provider) if `specialties`/`about` existed.

---

## 5. Stage 3 — Final keywords (corpus-aware)

A collection `keyword_df` stores `{ _id: phrase, df: <number of companies whose candidates contain it> }`.
Each company is counted **once** (flag `keywords.dfCounted`); the corpus size `N` (= companies counted) is kept
as a running counter.

```
df_eff  = max(df(p), MIN_DF)                 MIN_DF  = 3     (a one-off typo can't outrank real keywords)
idf     = ln(1 + N / df_eff)
score   = w × idf
common  = N ≥ 2000  AND  df(p) / N > 0.04    (phrase used by > 4 % of companies)
```

Selection (sorted by score, descending), up to **KEEP = 15**:

1. Skip `common` phrases.
2. Skip a phrase whose token set is entirely contained in one already selected
   (`payroll` after `payroll software`; a broader phrase after a narrower one is still allowed).
3. If fewer than **5** were selected, run again allowing `common` phrases.

**Batch flow:** (a) scan a batch, (b) `$inc` `keyword_df` for phrases of companies not yet counted
(aggregate per batch, one upsert per phrase), (c) read `df` for every phrase in the batch (`_id $in`, chunks of 5,000),
(d) score with `N = previous N + newly counted`, (e) write companies.

**Rebuild:** early companies were scored against a small corpus. "Rebuild keywords" walks all companies with
candidates by `_id` in batches of 500, re-reads `df`, recomputes `keywords.list` — no network.

---

## 6. Data model (MongoDB, `master_companies`)

```js
tech: {                         // technology scan result (same request)
  status: "found" | "none" | "blocked" | "dead" | "failed",
  items: [{ name, category }],  // ≤ 60
  scannedAt, attempts, retryAt, error
},
site: {                         // §3, ~0.5–3 KB
  v: 1, title, description, ogTitle, ogDescription, siteName, lang,
  metaKeywords: [], h1: [], h2: [], h3: [], nav: [],
  ldDescription, ldNames: [], ldTypes: [], ldTopics: [],
  parked, fetchedAt
},
keywords: {
  list: ["payment gateway", "upi", ...],   // ≤ 15, final
  candidates: [{ p, w }],                  // ≤ 40, pre-IDF, for rebuilds
  sources: ["site", "blitz"],
  dfCounted: true, v: 1, builtAt
}
```

Indexes:

```js
{ "tech.status": 1, domain: 1 }          // queue: never scanned ("tech.status": null) with a domain
{ "tech.status": 1, "keywords.builtAt": 1 } // backfill: scanned before keywords existed
{ "keywords.list": 1 }                   // search companies by what they do
```

Other collections: `keyword_df { _id: phrase, df }` and a control document
`harvest_meta { _id: "tech_finder", status, concurrency, waiting, scanned, counts{found,none,blocked,dead,failed}, kwDocs, keywords, rebuild{status,lastId,done,startedAt,finishedAt} }`.

**Storage:** ~3–5 KB per company for `site` + `keywords` → roughly 3–5 GB per million companies.

---

## 7. Status classification (why a page gave no text)

| Status | When |
|---|---|
| `found` | page read, technologies detected |
| `none` | page read, no technology matched (site text may still exist) |
| `blocked` | HTTP 403 / 429 / 503, or a bot-protection page ("just a moment", "checking your browser", captcha, "attention required", Vercel checkpoint, `cf-error-details`) |
| `dead` | `ENOTFOUND`, `ECONNREFUSED`, `EHOSTUNREACH`, TLS certificate errors, other HTTP 4xx |
| `failed` | timeouts and other temporary errors → retried up to **3 attempts, 6 h apart**; keywords wait for the final attempt |

Observed on a sample of 20 well-known sites: ~65 % found, ~30 % blocked (403), 1 dead.
Expect roughly a quarter to a third blocked at scale; those get provider-only keywords.

---

## 8. Runtime architecture & load

- **One background loop** in the worker process; Start / Pause from the admin page; settings in `harvest_meta`.
- **Batches of 100** companies; queue order: never scanned → failed-and-due-retry → backfill.
- **Concurrency** ("sites at once") 1–20, default 5.
- **Worker threads:** technology pattern matching costs **~0.9 s CPU per site on average, up to 2.3 s** on large
  `<head>`s. Run on the main Node thread it blocked the process for seconds (and caused false timeouts).
  Detection + site-text extraction therefore run in a pool of worker threads (default 2,
  `TECH_FINDER_THREADS`); a detection over 15 s kills and replaces its thread. Measured worst main-thread
  stall with threads: **17 ms**. Throughput ≈ **3 sites/s on 2 threads ≈ 250 k companies/day**.
- **Never fall back to main-thread detection** — if the thread file is missing, the job refuses to run.
- **Live work first:** the loop waits while an interactive list build is scanning technologies.
- **Kill switch:** `TECH_FINDER=off`.
- The "remaining" count runs in the background (cached 2 min) so the status API never blocks.

---

## 9. Sample output (20-site test, small corpus)

| Domain | Keywords (first few) |
|---|---|
| razorpay.com | payment gateway, upi, netbanking, credit card, debit card, in-store payments, payroll |
| darwinbox.com | human capital management, hr software, workforce planning, cloud hcm suite, agile hcm platform |
| chargebee.com | billing, revenue recognition, cpq, usage-based billing, recurring subscription, entitlement |
| postman.com | api engineering, api testing, api design, api network, api development |
| atlassian.com | jira, confluence, trello, bitbucket, project management, issue tracking |
| paytm.com | upi payments, recharge mobile, pay bill, money transfer, flight ticket |
| zomato.com | food delivery, restaurant discovery, dining |

Residual noise at small corpus size ("secret weapon", "two-year consecutive challenger") shrinks as `keyword_df`
grows; run **Rebuild keywords** after large growth.

---

## 10. Porting checklist (for another application)

1. Fetch the homepage once (or reuse an existing fetch). Classify failures as in §7.
2. Run §3 extraction off the main thread if pages are large or volume is high.
3. Implement §4 exactly: weights, list/standalone fields, tokenisation, RAKE splitting, normalisation,
   single-word rule, top-40 candidates.
4. Keep a phrase document-frequency table and a corpus counter; count each entity once.
5. Implement §5 scoring and selection; store candidates so lists can be rebuilt.
6. Provide a provider-text fallback (`about`, `specialties`, `industry`) for unreadable sites.
7. Re-tune Appendix B (BREAK) for your domain/language; it is the main quality lever.
8. Known limits / next steps: English-centric stopwords; no About-page fetch (best next quality gain, costs a
   2nd request); no JS rendering (SPA sites yield little text); no synonym merging.

---

## Appendix A — Stopwords

```
a about above across after again against all almost along already also although always am among an and another
any anyone anything are around as at away back be became because become becomes been before being below best
better between both but by can cannot could did do does doing done down during each either else enough etc even
ever every few for from further get gets getting give given go going got had has have having he her here hers him
his how however i if in into is it its itself just keep least less like made make makes making many may me more
most much must my near need needs never new next no nor not now of off often on once one only onto or other our
ours out over own per please put rather really same see seem several she should since so some still such take
than that the their theirs them then there these they this those through thus to together too toward towards
under until up upon us use used uses using very via want was we well were what whatever when where whether which
while who whom whose why will with within without would yet you your yours yourself everything everyone something
someone anywhere everywhere let lets s t re ve ll d m
```

## Appendix B — BREAK words (split a phrase) and WEAK nouns (trimmed at edges)

**BREAK**
```
leading leader leaders best top trusted official website site home homepage welcome world worldwide global
innovative innovation smart simple easy fast faster quick quality premium professional expert experts experience
experienced excellence great amazing powerful modern future next generation next-gen new-age one-stop complete
comprehensive end-to-end seamless unique reliable affordable perfect ultimate world-class award winning
award-winning fastest largest biggest number value values mission vision story journey learn more read click here
now today free trial demo request started get start sign signup login log contact touch call email phone
subscribe newsletter download privacy policy terms conditions cookie cookies copyright rights reserved menu search
close open toggle navigation skip content main page pages section view all see explore discover find browse
overview introduction resources resource blog blogs news press media careers career jobs job events event webinar
webinars faq faqs help support pricing plans plan about info information inc ltd llc pvt private limited corp
corporation group gmbh llp plc srl year years day days time times way ways thing things lot lots kind kinds part
grow growing growth build built building builder perform run running organize discuss evolving work works working
include includes including help helps helping manage managing enable enables enabling power powered powering
simplify simplifies automate automates automated streamline streamlines deliver delivers delivering transform
transforms boost boosts scale scaling drive drives driving create creates creating connect connects connecting
unlock unlocks empower empowers empowering thousand thousands million millions billion level crafted designed made
ready right better good everything anything nothing chapter reflection clarity try chat meet place choose entered
line bring ship moving answer save smarter possible list cover beyond trust entire provide provides providing
popular convert rely agree outcome matter win elevate success engage offer offers offering stage lifetime
supercharge understanding unify process stay reveal shared type size online reimagine think thinking ready-made
idea ideas turn imagine love loved join joined trusted-by hundred hundreds dozen dozens latest
```

**WEAK** (filler at a phrase edge, meaningful inside: "customer data platform")
```
solution service product company business customer client team people partner user brand
```

## Appendix C — Generic menu labels (dropped from `nav`)

```
home · about · about us · contact · contact us · blog · careers · login · log in · sign in · sign up · get started ·
pricing · resources · partners · support · news · press · faq · team · our team · events · company · solutions ·
products · services · industries · customers · case studies · request a demo · book a demo · demo · learn more ·
more · menu · investors · leadership · privacy · terms · help · help center · docs · documentation · community ·
shop · cart · account · english
```

## Appendix D — Words never singularised (KEEP_PLURAL)

```
saas paas iaas news analytics logistics sales payments ops devops mlops erp crm aws gps sms ads electronics
pharmaceuticals cosmetics robotics telematics mechanics physics graphics economics genomics diagnostics biologics
textiles chemicals metrics insights jeans glass gas class bus plus us
```

---

### Source files (this codebase)

| File | Role |
|---|---|
| `src/lib/techscan/site-text.js` | §3 extraction (runs in the worker thread) |
| `src/lib/techscan/detect-thread.js`, `detect-pool.ts` | worker-thread pool: detection + extraction |
| `src/lib/techscan/index.ts` (`scanTechDetailed`) | fetch, status classification, returns techs + site |
| `src/lib/enterprise/keywords.ts` | §4–§5 candidates, scoring, selection |
| `src/lib/enterprise/tech-finder.ts` | background loop, keyword_df, backfill, rebuild |
| `src/app/api/admin/tech-finder/route.ts` | admin API: start / pause / concurrency / rebuild |
| `src/components/thyleads/tech-finder-panel.tsx` | admin UI panel on Data Harvest |
| `src/lib/models/master-company.ts` | schema: `tech`, `site`, `keywords` + indexes |
