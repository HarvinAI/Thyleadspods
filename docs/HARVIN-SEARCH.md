# Harvin Search: our own search engine for accounts and contacts

One search box over the harvest database: plain-English queries, BM25 keyword relevance, typo-tolerant company
names, meaning (vector) search, structured filters, lookalikes, and the contacts at each company. It runs as its
own process (`search.cjs`, from `scripts/search-service.ts`), like the mail relay, so the web servers never load
native code or index files. MongoDB stays the source of truth; every index file can be rebuilt from it.

## How it works

```
harvest DB (master_companies) ──change stream──┐
main DB (contactdirectories) ──updatedAt poll──┤
                                               ▼
                       search service (one Node process)
       coordinator: parse query → fan out → merge (RRF) → boosts → one per domain → contacts
         │ worker thread × N  (each owns some shards; companies are hashed to shards by id)
         ▼
       shard k: SQLite FTS5 (BM25)  ·  trigram name index  ·  in-memory filter columns
                USearch HNSW (main, read from disk) + small in-memory delta  ·  flat int8 vectors
```

- **Keyword:** FTS5 BM25 over name, website keywords, specialties, site text and about (weighted 3/4/2/2/0.6).
- **Names:** trigram candidates + same-prefix candidates, ranked by edit distance, then company size.
- **Meaning:** embeddings of a company profile (industry, keywords, specialties, site text, about).
  - The default `hash` embedder is free and lexical. Set `EMBED_PROVIDER=gemini` for real semantic vectors.
  - **Changing the embedder needs a full re-index** (Re-index all).
- **Filters:** country, team country, industry, employees, revenue, founded year, technologies (all/any), exclude domains, hide subsidiaries.
  - They are checked against compact in-memory columns, so a broad filter costs a few ms per shard, not a database scan.
- **Ranking:** reciprocal rank fusion of keyword and meaning lists, small boosts for size, company-group parents (the graph signal) and matching both ways.
  - One result per domain.
- **Lookalikes:** "companies like X" finds X by name, searches with its profile and excludes X.
- **Contacts:** title rules (CTO, VP Sales, Head of …) or decision makers (founder, C-level, VP, head, director) at the result domains.
  - Only has-email / has-phone flags leave the service, never the values.
- **Updates:**
  - Change stream from `master_companies`, flushed every 1.5 s.
  - New vectors go to a small in-memory index and are merged into the main index when a shard has 50k pending (checked every 10 min) and at the end of a full load.
  - If the resume point falls out of the oplog, it re-indexes everything (idempotent).

## Run it

Same image as web. Command: `node --disable-warning=ExperimentalWarning search.cjs`.

| Env | Default | Meaning |
|---|---|---|
| `HARVEST_MONGO_URI` | | Harvest DB (companies) |
| `MONGO_URI` | | Main DB (contacts) |
| `SEARCH_DATA_DIR` | `./search-data` | Index files (image: `/search-data`) |
| `SEARCH_SHARDS` | `8` | Fixed at first load; changing it means re-indexing into a new dir |
| `SEARCH_WORKERS` | CPU count | Worker threads |
| `SEARCH_HOST` / `SEARCH_PORT` | `127.0.0.1` / `8790` | Keep it private |
| `SEARCH_TOKEN` | | Bearer token required on every route except `/health` |
| `EMBED_PROVIDER` / `EMBED_MODEL` / `EMBED_DIM` | `hash` / `gemini-embedding-001` / `256` | `gemini` uses `GEMINI_API_KEY` |
| `SEARCH_VECTOR_MODE` | `view` | `view` reads vectors from disk (low RAM); `memory` loads them |
| `SEARCH_SQLITE_CACHE_MB` | `16` | Per shard |
| `SEARCH_HNSW_M` / `SEARCH_HNSW_EF_ADD` / `SEARCH_HNSW_EF` | `24` / `128` / `256` | Graph quality vs speed |
| `SEARCH_LOAD_PAUSE_MS` | `0` | Pause between full-load batches, to spare the harvest DB (prod: 2000) |
| `SEARCH_VECTOR_MIN` | `0.2` | Meaning-only matches below this similarity are dropped |

App side:
- Set `HARVIN_SEARCH_URL` and `HARVIN_SEARCH_TOKEN`.
- The superadmin test page is **Harvin Search** (`/harvin-search`), backed by `/api/admin/harvin-search`.

HTTP API:

| Route | Purpose |
|---|---|
| `POST /search` `{ q, filters?, text?, semantic?, people?, limit, offset }` | Search |
| `GET /suggest?q=&mode=suggest\|fuzzy` | Name autocomplete / typo search |
| `POST /parse` | Query parsing only |
| `GET /status` | Status |
| `POST /admin/sync {action: full\|pause\|resume}` | Control the sync |
| `POST /admin/compact` | Merge pending vectors |
| `GET /health` | Health check |

## Measured (synthetic data, MacBook with 8 GB RAM, 8 shards)

| | 1M companies |
|---|---|
| Full load incl. vector index | 4 min 33 s (≈ 6.8k companies/s; 8M ≈ 35–40 min) |
| Disk | 2.0 GB (8M ≈ 16 GB) |
| Process memory | 560–700 MB |
| Autocomplete | 1–7 ms median |
| Name with a typo | 31–44 ms |
| Keyword | 8–10 ms |
| Keyword + broad filter | 10 ms |
| Meaning | 2 ms warm |
| Meaning + broad filter | 85 ms |
| Hybrid | 9–16 ms |
| Full plain-English query with contacts | 50–54 ms |
| Filters only, largest first | 1–2 ms |
| Vector recall@20 vs brute force | 0.87–0.91 (on hash vectors; real embeddings usually score higher) |

The laptop was swapping heavily during the runs, so slow tails and concurrent throughput there are not
representative. Measure again on the target VM.

## Known limits

- **Funding and business model** aren't in `master_companies`; the parser recognises them and reports them as not applied.
- **Merging vectors** blocks that shard's queries while it rebuilds (about 5 s per 125k companies, so about 40–60 s per shard at 8M).
- **Unreachable vectors.** About 0.5% of vectors can be unreachable in HNSW (a known property of the algorithm). Keyword search usually still finds those companies.
- **Hash embedder** matches words, not meaning. Use Gemini embeddings for real semantic search; that costs money once per company and again when a profile changes.
