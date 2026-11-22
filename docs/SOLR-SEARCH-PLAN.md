# Solr search for Data Building: implementation plan

**Goal.** When a user creates a new list in Data Building, find matching companies in our own harvest
database first (via Apache Solr), and only fall back to the external Leadgen / Blitz discovery for the rest.
Users get results faster, companies we already paid for are reused, and the search can use our own
enrichments (technologies, website keywords, workforce country, parent company).

**Principle.** Solr is a search copy of `master_companies` (harvest DB). MongoDB stays the source of truth.
Solr results become normal `BuildAccount` rows, so everything after discovery (pick, people, enrichment,
exclusions, TAL, export) keeps working unchanged. If Solr is down or empty, lists behave exactly as today.

---

## Today vs. target

```
TODAY
Wizard → BuildRun → discover stage → "fresh" task → Leadgen /flows/discover
                                                     (Gemini keywords → Blitz search → Gemini score)
       → BuildAccount → extras → find_leads → enrich_leads → exclusions → score → prepare

TARGET
Wizard (+ lookalikes, technology, staff country)
  → BuildRun → discover stage
       1. "local" task  → Solr (filters + keywords + vectors, exclusions inside the query)
                        → BuildAccount (source:"harvest", harvest fields prefilled)
                        → existing "score" task → Leadgen score-and-leads (scoring only, no Blitz search)
       2. too few results? → existing "fresh" task → Leadgen /flows/discover
                             with exclude_domains = everything Solr returned
  → extras → find_leads → enrich_leads → exclusions → score → prepare   (unchanged)

Harvest DB (master_companies) ──change streams──► sync job ──► Solr "companies" collection
```

---

## Phase 0: prerequisites and decisions

1. **Data-quality report.** An admin card or script that runs on the server (the harvest DB isn't reachable
   from laptops). For each field, the % of companies filled and the top values. For each finder, the % done
   (tech, keywords, parent, workforce). It shows which filters are reliable before we build them.
   - Fields: `industry`, `categories`, `size`, `employeesOnLinkedin`, `revenueRange`, `foundedYear`, `type`,
     `hq.countryCode`, `hq.city`, `domain`, `about`, `specialties`, `tech.status`, `keywords.list`,
     `corp.status`, `workforce.status`, `lastSeenAt` age buckets.
   - Output: a table in the Data Harvest page, plus total company count.
2. **Decisions to record before Phase 1:**
   - Where Solr runs: Docker on the app VM, a separate VM, or a managed host. Recommended: a separate VM or
     container with its own memory, so search load never competes with the app.
   - Embedding model for vectors: a hosted embedding API (e.g. Voyage AI) or an open-source model on our own
     server (e.g. a small sentence-transformer). This decides vector dimension and cost.
   - Fix the 16 MB risk first or not (see Phase 6, step 10).

**Done when:** the report shows real coverage numbers and the three decisions are written down.

---

## Phase 1: Solr infrastructure

1. **Run Solr 9 (single node to start).** Pin an exact 9.x image tag in `docker-compose` (no floating `latest`).
   Persistent volume for the index, heap sized to data (start ~4–8 GB heap on a 16 GB machine for a few
   million companies; tune after the first full load).
2. **Security.** Basic auth enabled, not exposed to the internet, reachable only from the app/worker network.
   Credentials in env: `SOLR_URL`, `SOLR_USER`, `SOLR_PASSWORD`, `SOLR_COLLECTION=companies`.
3. **Create the `companies` collection** with the schema below (managed schema checked into the repo as
   `infra/solr/companies/` so it is versioned and reproducible).
4. **Backups.** Solr backup API to disk/bucket nightly. It can always be rebuilt from MongoDB, so backups
   only shorten recovery time.

### Schema (first version)

| Solr field | Type | From `master_companies` | Used for |
|---|---|---|---|
| `id` | string (unique key) | `_id` | Join back to Mongo |
| `linkedin_url` | string | `linkedinUrl` | Dedupe, skip Blitz lookups |
| `domain` | string | `domain` | Dedupe by domain (collapse), exclusions |
| `name` | text + string copy | `name` | Keyword search, sorting |
| `industry` | string, multi-facet | `industry` | Filter + facet |
| `categories` | string, multivalued | `categories` | Filter + facet |
| `employees` | pint | `employeesOnLinkedin` | Range filter |
| `size_band` | string | `size` | Facet |
| `revenue_band` | string | `revenueRange` (normalised) | Filter (+ "unknown") |
| `founded_year` | pint | `foundedYear` | Range filter |
| `company_type` | string | `type` | Filter |
| `hq_country` / `hq_region` / `hq_continent` / `hq_city` | string | `hq.*` | Filter + facet |
| `tech` | string, multivalued | `tech.items[].name` | "Uses technology X" |
| `tech_category` | string, multivalued | `tech.items[].category` | "Uses any CRM" |
| `keywords` | text + string copy, multivalued | `keywords.list` | Keyword search + facet |
| `specialties` | text, multivalued | `specialties` | Keyword search |
| `site_text` | text | `site.title`, `site.description`, `site.h1` | Keyword search |
| `about` | text | `about` (trimmed) | Keyword search (low weight) |
| `business_type` | string | new label (Phase 2) | "B2B only", "exclude agencies" |
| `parent_id` / `ultimate_id` | string | `corp.parent.companyId`, `corp.ultimate.companyId` | Hide subsidiaries, group families |
| `corp_relation` | string | `corp.parent.relation` | Hide duplicate / regional pages |
| `staff_top_country` | string | `workforce.topCountry` | "Staff mostly in IN" |
| `staff_countries` | string, multivalued | `workforce.distribution[].country` (share ≥ 10%) | "Has a team in IN" |
| `hq_mismatch` | boolean | `workforce.hqMismatch` | Filter |
| `last_seen` | pdate | `lastSeenAt` | Freshness boost / filter |
| `profile_text` | stored only | built in Phase 2 | Re-ranking, "why it matches" |
| `vector` | `DenseVectorField` (cosine, HNSW) | embedding of `profile_text` (Phase 3) | Meaning + lookalike search |

Text analysis: English stemming, lowercase, ASCII folding, and a **synonyms file**
(`ecommerce, e-commerce, online store`; `hr, human resources`; `saas, software as a service`, …) that we grow
from real searches.

**Done when:** Solr is running, the collection exists with this schema, and a hand-indexed test document can
be filtered, searched by keyword and searched by vector.

---

## Phase 2: data refinement in MongoDB

1. **`profile` text per company** (new field `search.profile`, rebuilt when its inputs change):
   `name · industry · categories · keywords.list · specialties · site.title · site.description · about (first ~400 chars)`.
   Short, factual, without marketing filler. This text is what gets embedded and shown to the AI scorer.
2. **Business-type label** (`search.businessType`: `b2b` / `b2c` / `b2b2c` / `agency` / `marketplace` /
   `software_vendor` / `unknown`). Start rule-based from keywords, specialties and industry. Optionally a cheap
   AI pass only for companies the rules leave `unknown`.
3. **Normalisation helpers** (shared with the query builder):
   - Country/region mapping: "Europe", "Southeast Asia", "Middle East" → ISO country lists (`countries.ts`).
   - Revenue band normalisation to a fixed set plus `unknown`.
   - Size: always use `employeesOnLinkedin` for ranges, `size` only as fallback.
4. **Duplicate handling:** one "primary" company per domain, preferring the parent from `corp` and the
   biggest page. Store `search.primary: true/false` so Solr can filter out secondary pages.
5. **Background job** `src/lib/enterprise/search-profile.ts` (same pattern as the tech/parent finders:
   harvest_meta state, start/pause panel on the Data Harvest page, `SEARCH_PROFILE=off` kill switch).

**Done when:** every company with enough data has `search.profile`, `search.businessType` and
`search.primary`, and the data-quality report shows their coverage.

---

## Phase 3: embeddings (vectors)

1. **Embedding client** `src/lib/search/embed.ts`: one function `embed(texts[]) → number[][]`, batching, retry,
   rate limiting. The model and dimension come from env (`EMBED_PROVIDER`, `EMBED_MODEL`, `EMBED_DIM`).
2. **Store vectors in MongoDB** (`search.vector`, `search.vectorModel`, `search.vectorAt`) so Solr can be
   rebuilt without paying to embed again.
3. **Backfill job** (inside the Phase 2 job or its own): embed companies whose `search.profile` changed or
   whose `vectorModel` differs from the current one. Daily cap and cost counter on the panel, like the
   workforce finder.
4. **Cost estimate before running:** number of companies × average profile tokens × model price. Shown on the
   panel before Start.

**Done when:** vectors exist for the target share of companies, and changing a profile re-embeds it.

---

## Phase 4: sync job, MongoDB → Solr

New file `src/lib/search/solr-sync.ts`, started in the worker from `src/instrumentation.ts`
(`SOLR_SYNC=off` kill switch).

1. **Mapper** `toSolrDoc(company)` that produces the schema above from one `master_companies` document.
   Pure function, unit-tested.
2. **Full load:** stream `master_companies` in `_id` order, 1,000 docs per Solr update request, commit at the
   end. Progress and last `_id` in `harvest_meta` (`_id: "solr_sync"`) so it resumes after a restart.
3. **Live updates:** MongoDB change stream on `master_companies` (needs a replica set, which the harvest DB
   has). On insert/update: re-read the full doc, map, upsert into Solr. On delete: delete by id. Batch
   changes for ~1 s before sending. Save the **resume token** in `harvest_meta` after every batch.
4. **Commits:** soft commit every few seconds (results visible quickly), hard commit every minute.
5. **Reconcile:** nightly compare counts and a sample of `updatedAt` vs Solr; re-send anything stale.
   "Full re-index" button on the panel for schema changes.
6. **Panel on Data Harvest page:** docs in Solr vs Mongo, lag (oldest unsynced change), last error,
   Pause/Resume, Re-index.

**Done when:** a change in Mongo (e.g. the tech finder adds technologies) shows up in Solr within seconds,
and a restart resumes from the saved token without a full reload.

---

## Phase 5: query builder

New file `src/lib/search/solr.ts`.

1. **Client:** `solrSelect(params)` with timeout, auth, and errors that never throw into the build (return
   `{ ok:false }` so the build falls back to Leadgen).
2. **`icpToSolr(run.icp, profile, exclusions)` →** Solr request:
   - **Hard filters (`fq`):** industry, categories, employees range, HQ countries (mapped from region names),
     revenue band (with "include unknown"), founded year, technologies, business type, staff country,
     `primary:true`, and "hide subsidiaries / duplicate pages" when chosen.
   - **Exclusions inside the query (`fq=-domain:(…)`):** own domain, profile `clients` and `dnc`, Exclusion
     collection, active ExclusionRules, open opportunities, domains from earlier runs of the same profile.
     Large lists go through a Solr terms filter, not a giant OR.
   - **Keyword part (edismax):** buyer keywords on `keywords^4 name^3 specialties^2 site_text^2 about^0.5`.
   - **Vector part (`{!knn}`):** the buyer-profile vector and, when lookalikes are given, the customer
     fingerprint vector (average of their vectors).
   - **Combining:** hybrid scoring (keyword score + vector similarity, weights in config), lookalike vector
     weighted highest when present.
   - **One per domain:** `{!collapse field=domain}`.
   - **Paging:** `cursorMark` so batches continue where the last one stopped.
3. **Facets endpoint** for the wizard (counts per industry, country, size band, technology) so options show
   "Fintech (12,340)" and users never build a zero-result search.
4. **Lookalike resolution** `resolveCustomers(domainsOrNames)`: match to `master_companies` by domain, then
   `corp.nameKey`; return the matches and their common attributes (top industries, size range, countries,
   technologies) as suggested filters. Unknown customers can be fetched on demand from Blitz Company
   Enrichment (1 record each), behind a setting.
5. **Tests:** unit tests for `icpToSolr` (region mapping, exclusions, unknown handling) and a small fixture
   collection for integration tests.

**Done when:** for a few real past ICPs, the Solr query returns sensible companies with exclusions applied,
and facets return counts in well under a second.

---

## Phase 6: hook into the build pipeline

All in `src/lib/enterprise/build-runner.ts` unless noted. Behind `DATA_BUILDING_LOCAL_SEARCH=on`.

1. **New task kind `"local"`** in the `Task["kind"]` union (`build-runner.ts:131`).
2. **Queue it first:** where the criteria stage queues the first `fresh` task (`build-runner.ts:1171-1175`),
   queue `local` instead when the flag is on and Solr is healthy.
3. **Run it** (next to the `fresh` branch in `taskBody`/`stepTask`, `build-runner.ts:690-707` and
   `1108-1121`): `local` calls `solr.ts` directly (no Leadgen job, no polling). Batch sizes mirror `fresh`
   (first 25 fast, then 1,000).
4. **Save results** with the `applyResults` logic used for `fresh` (`build-runner.ts:792-821`): domain
   normalisation, `JUNK_DOMAINS`, `BuildAccount` upsert with `source:"harvest"`.
5. **Prefill from the harvest DB** in `applyCompany` (`build-runner.ts:253-281`): LinkedIn URL, employees,
   HQ, industry, revenue band, about/specialties/founded/followers (`ACCOUNT_PROFILE_KEYS`), technologies.
   Mark which values came from harvest so later steps skip the matching Blitz calls and tech scans.
6. **Score them** by queueing the existing `score` task (Leadgen `score-and-leads`, `build-runner.ts:712`)
   with the Solr companies. Same scorer, so High/Medium/Weak mean the same thing for both sources.
   (Alternative later: our own LLM scorer fed with `search.profile`, no crawl needed.)
7. **Fallback:** if Solr returns fewer companies than the batch size, or Solr errors, queue the old `fresh`
   task with `exclude_domains` = everything Solr already returned. Reuse the auto-continue rules
   (`keepDiscovering`, `MAX_DISCOVER_BATCHES`, `build-runner.ts:1117-1121`).
8. **Run state:** store `run.localCursor`, `run.localExhausted`, `run.counts.fromHarvest`, so "Find more"
   continues Solr first, then Leadgen.
9. **Progress text** (`build-runner.ts:1131`): "Found 640 matches in our database · searching for more".
10. **16 MB guard:** `fill` → `mergeAccounts` (`build-import.ts:39`) writes every account into one
    AccountsSheet document. Before raising list sizes, move rows into their own collection or cap rows per
    sheet. (Do this before turning the flag on for big lists.)
11. **Skip duplicate work downstream:** in the extras stage, don't tech-scan companies whose technologies came
    from harvest (fresh enough), and skip Blitz domain-to-LinkedIn / company enrichment when the LinkedIn URL
    and profile are already filled.

**Done when:** a list built with the flag on fills from Solr first, scores via Leadgen, tops up from
Leadgen discovery when needed, and the Pick step / people search / TAL work exactly as before.

---

## Phase 7: wizard inputs

`src/components/enterprise/data-building/icp-form.tsx`, `build-wizard.tsx`, carried in `run.icp`.

1. **Current customers / lookalikes:** domains or names. Prefilled from the profile's `clients`. Shows
   "Matched 3 of 4" chips and the suggested filters from `resolveCustomers`. Matched customers and their
   subsidiaries are excluded automatically.
2. **Uses technology** (multi-select with counts from facets).
3. **Staff located in** (countries) and "Staff mostly outside HQ country".
4. **Business type** (B2B / B2C / exclude agencies / exclude software vendors).
5. **Hide subsidiaries and duplicate pages** (toggle).
6. **Live counts** next to filter options (from the facets endpoint) and an estimate line:
   "≈ 2,400 matches in our database".
7. **Make filters honest:** revenue / category / business model become real filters when the data exists.
   Where they still only guide the scorer, label them "preference" in the UI.

**Done when:** a user can build a list with lookalikes and technology filters, and sees counts before running.

---

## Phase 8: rollout

1. **Shadow mode first:** with `DATA_BUILDING_LOCAL_SEARCH=shadow`, run the Solr query alongside the normal
   flow, store its results on the run (not shown to users), and compare: overlap with Leadgen results, share of
   Solr companies that score High, time to first results.
2. **Internal workspaces:** flag `on` for our own workspace, review lists manually.
3. **Gradual on:** per-workspace flag, then default on.
4. **Metrics on the admin page:** % of accounts from harvest vs Leadgen, Blitz records saved, average score of
   harvest-sourced accounts, Solr latency, sync lag.

**Done when:** harvest-sourced accounts score at least as well as Leadgen ones, and Blitz usage per list drops.

---

## Phase 9: later

1. **"What you do and who you sell to" box → buyer profile.** One Claude call flips the seller description
   into buyer industries, keywords, a meaning sentence and exclusions, shown as editable chips. The meaning
   sentence is embedded for the vector part.
2. **AI re-check of the top 50–100** with a one-line "why it matches", using `search.profile` (no crawl).
3. **Own scorer** to replace Leadgen scoring for harvest companies (lower cost, tunable prompt in this repo).
4. **Standalone search page** over the harvest DB (filters, counts, export, "add to list").

---

## Files

| New | Purpose |
|---|---|
| `infra/solr/companies/` | Solr schema, synonyms, solrconfig |
| `docker-compose` service `solr` | Solr container (or separate VM) |
| `src/lib/search/solr.ts` | Client, `icpToSolr`, facets, `resolveCustomers` |
| `src/lib/search/solr-sync.ts` | Full load, change streams, reconcile |
| `src/lib/search/embed.ts` | Embedding client |
| `src/lib/enterprise/search-profile.ts` | Profile text, business type, primary flag, vectors |
| `src/components/thyleads/search-panels.tsx` | Admin panels: profile/vector job, Solr sync status, quality report |
| `src/app/api/admin/search/*` | Admin routes for those panels |
| `src/app/(enterprise)/api/data-building/facets/route.ts` | Facet counts for the wizard |

| Changed | Change |
|---|---|
| `src/lib/models/master-company.ts` | `search.*` fields and indexes |
| `src/lib/enterprise/build-runner.ts` | `local` task, prefill, fallback, progress text |
| `src/lib/enterprise/build-import.ts` | 16 MB guard for AccountsSheet |
| `src/lib/enterprise/exclusions.ts` | Load exclusions for use before the query |
| `src/components/enterprise/data-building/icp-form.tsx`, `build-wizard.tsx` | New inputs, live counts |
| `src/instrumentation.ts` | Start sync and profile workers |

## Env

`SOLR_URL`, `SOLR_USER`, `SOLR_PASSWORD`, `SOLR_COLLECTION`, `SOLR_SYNC`, `DATA_BUILDING_LOCAL_SEARCH`
(`off` / `shadow` / `on`), `SEARCH_PROFILE`, `EMBED_PROVIDER`, `EMBED_MODEL`, `EMBED_DIM`.

## Risks

| Risk | Mitigation |
|---|---|
| Harvest coverage thin for niche industries / small companies | Leadgen fallback always on; per-list "from harvest" share in metrics |
| Stale data (`lastSeenAt` old) | Freshness boost, periodic re-harvest, show "last updated" |
| AccountsSheet 16 MB limit | Phase 6 step 10 before big lists |
| Sync lag or Solr outage | Resume tokens, reconcile job, build falls back to Leadgen on any Solr error |
| Embedding cost | Stored vectors, daily cap, embed only changed profiles |
| Scorer mismatch between sources | Same Leadgen scorer for both in the first version |
| Domain duplicates | `search.primary` + Solr collapse on domain |

## Open questions

1. Where will Solr run, and how much memory can it get?
2. Which embedding model (hosted vs self-hosted)?
3. How many companies are in the harvest DB today, and how fast is it growing?
4. Should users on the Free plan get harvest results (no Blitz cost to us) beyond the current 150 cap?

## Suggested order and rough effort

| Phase | Effort |
|---|---|
| 0 Data-quality report + decisions | 1–2 days |
| 1 Solr infrastructure + schema | 2–3 days |
| 2 Data refinement (profile, business type, primary) | 3–4 days |
| 3 Embeddings | 2–3 days (+ backfill time) |
| 4 Sync job | 3–4 days |
| 5 Query builder + facets + lookalikes | 4–5 days |
| 6 Build-runner hook + 16 MB guard | 4–5 days |
| 7 Wizard inputs | 3–4 days |
| 8 Shadow mode + rollout | 1–2 weeks of observation |

Phases 1–3 can run in parallel with Phase 0 once the decisions are made. Phase 6 can start with
keyword-only Solr search (no vectors) and add vectors when Phase 3 is done.
