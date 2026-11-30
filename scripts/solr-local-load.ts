/*
 * Load harvest companies (master_companies) into a LOCAL Solr for testing Harvest Search.
 *
 *   npx tsx scripts/solr-local-load.ts --limit 500000          # load (or continue loading) up to 500k companies
 *   npx tsx scripts/solr-local-load.ts                         # load everything (8.6M: hours through a tunnel)
 *   npx tsx scripts/solr-local-load.ts --reset --limit 500000  # empty the Solr core first
 *   npx tsx scripts/solr-local-load.ts --per-category 12000    # a test sample: up to 12k from every harvest category
 *   npx tsx scripts/solr-local-load.ts --per-category 12000 --from "Oil and Gas"   # continue a sample run
 *   npx tsx scripts/solr-local-load.ts --biggest 100000        # add the biggest companies (global top N + N/4 per sample country)
 *
 * Reads HARVEST_MONGO_URI from .env.local and connects through an SSH tunnel instead of the VM's internal IP
 * (--mongo 127.0.0.1:27018 by default). Read-only on MongoDB: nothing is written to the harvest DB.
 * Writes to SOLR_URL (default http://localhost:8983/solr), core SOLR_COLLECTION (default companies).
 * The full load is resumable: the last loaded company id is kept in .solr-local-load.json (git-ignored), so a
 * stopped run continues where it left off. --limit counts companies added in this run. Companies are stored in
 * harvest order (category by category), so a partial full load is lopsided; use --per-category for testing.
 */
import fs from "node:fs";
import path from "node:path";
import { MongoClient, ObjectId } from "mongodb";
import { SOLR_SOURCE_FIELDS, ensureSolrSchema, solrCommit, solrCount, solrDeleteAll, solrUpsert, toSolrDoc } from "../src/lib/search/solr";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const LIMIT = Number(arg("limit") || 0) || Infinity;
const PER_CATEGORY = Number(arg("per-category") || 0);
const BIGGEST = Number(arg("biggest") || 0);
const SAMPLE_COUNTRIES = ["US", "IN", "GB", "DE", "CA", "AU", "AE", "SG"];
const STATE = path.join(process.cwd(), ".solr-local-load.json");
const readState = (): { lastId?: string } => { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { return {}; } };
const MONGO_HOST = arg("mongo") || "127.0.0.1:27018";
const BATCH = 1000;
process.env.SOLR_URL ||= "http://localhost:8983/solr";

function mongoUri(): string {
  const env = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
  const line = env.split("\n").find((l) => l.startsWith("HARVEST_MONGO_URI="));
  if (!line) throw new Error("HARVEST_MONGO_URI not found in .env.local");
  const u = new URL(line.slice("HARVEST_MONGO_URI=".length).trim().replace(/^["']|["']$/g, ""));
  u.host = MONGO_HOST;
  u.searchParams.set("directConnection", "true");
  u.searchParams.delete("replicaSet");
  return u.toString();
}

async function main() {
  await ensureSolrSchema();
  if (process.argv.includes("--reset")) { await solrDeleteAll(); fs.rmSync(STATE, { force: true }); console.log("Solr core emptied."); }
  const after = PER_CATEGORY || BIGGEST ? undefined : readState().lastId;
  const already = await solrCount();
  console.log(`Solr has ${already.toLocaleString()} companies${after ? `, continuing after ${after}` : ""}.${PER_CATEGORY ? ` Sample: up to ${PER_CATEGORY.toLocaleString()} per category.` : ` Limit this run: ${LIMIT === Infinity ? "none" : LIMIT.toLocaleString()}.`}`);

  let client = await MongoClient.connect(mongoUri(), { serverSelectionTimeoutMS: 30_000, socketTimeoutMS: 300_000 });
  let db = client.db();
  let coll = db.collection("master_companies");
  // One query with automatic recovery: if the tunnel drops mid-way, reconnect and re-run the query, skipping
  // what was already read (re-sending a few companies is harmless: same id, replaced). Up to 20 retries.
  async function* query(make: (c: typeof coll) => ReturnType<typeof coll.find>) {
    let done = 0;
    for (let attempt = 0; ; attempt++) {
      try {
        for await (const doc of make(coll).skip(done)) { done++; yield doc; }
        return;
      } catch (e) {
        if (attempt >= 20) throw e;
        console.log(`connection problem (${String(e instanceof Error ? e.message : e).slice(0, 80)}); reconnecting in 10 s…`);
        await new Promise((r) => setTimeout(r, 10_000));
        await client.close().catch(() => undefined);
        client = await MongoClient.connect(mongoUri(), { serverSelectionTimeoutMS: 60_000, socketTimeoutMS: 300_000 }).catch(() => client);
        db = client.db();
        coll = db.collection("master_companies");
      }
    }
  }
  const projection = Object.fromEntries(SOLR_SOURCE_FIELDS.split(" ").map((f) => [f, 1]));
  // Sample mode: N companies from each harvest category (index { categories, ... }); a company in several
  // categories is simply sent again (same id, replaced). Full mode: everything in _id order.
  async function* source() {
    if (BIGGEST) {
      // Biggest companies by LinkedIn employees, via the { employeesOnLinkedin: -1, _id: 1 } and
      // { hq.countryCode: 1, employeesOnLinkedin: -1, _id: 1 } indexes (no sort in memory).
      console.log(`global top ${BIGGEST.toLocaleString()}…`);
      yield* query((c) => c.find({ employeesOnLinkedin: { $ne: null } }, { projection, batchSize: BATCH }).sort({ employeesOnLinkedin: -1, _id: 1 }).limit(BIGGEST));
      for (const cc of SAMPLE_COUNTRIES) {
        console.log(`top ${Math.ceil(BIGGEST / 4).toLocaleString()} in ${cc}…`);
        yield* query((c) => c.find({ "hq.countryCode": cc }, { projection, batchSize: BATCH }).sort({ employeesOnLinkedin: -1, _id: 1 }).limit(Math.ceil(BIGGEST / 4)));
      }
      return;
    }
    if (PER_CATEGORY) {
      const labels = (await db.collection("blitz_harvest_jobs").find({}, { projection: { label: 1 } }).toArray()).map((j) => String(j.label));
      // --from "<label>": continue a sample run from that category (e.g. after the tunnel dropped).
      const from = arg("from");
      const start = from ? Math.max(0, labels.indexOf(from)) : 0;
      for (const label of labels.slice(start)) {
        console.log(`category ${label}…`);
        // Spread across the main countries (harvest order alone can leave a country out entirely), then a
        // third from anywhere. Uses the { categories, hq.countryCode, size } index.
        for (const cc of SAMPLE_COUNTRIES) yield* query((c) => c.find({ categories: label, "hq.countryCode": cc }, { projection, batchSize: BATCH }).limit(Math.ceil(PER_CATEGORY / 12)));
        yield* query((c) => c.find({ categories: label }, { projection, batchSize: BATCH }).limit(Math.ceil(PER_CATEGORY / 3)));
      }
      return;
    }
    yield* query((c) => { const cur = c.find(after ? { _id: { $gt: new ObjectId(after) } } : {}, { projection, batchSize: BATCH }).sort({ _id: 1 }); return LIMIT !== Infinity ? cur.limit(LIMIT) : cur; });
  }

  const t0 = Date.now();
  let loaded = 0;
  let batch: Array<Record<string, unknown>> = [];
  let inflight: Promise<void> | null = null; // one Solr request in flight while the next batch is read
  const send = async (docs: Array<Record<string, unknown>>) => {
    if (inflight) await inflight;
    // Solr upserts retry too (a local Solr restart shouldn't end the run).
    const up = async () => { for (let i = 0; ; i++) { try { return await solrUpsert(docs, 60_000); } catch (e) { if (i >= 5) throw e; await new Promise((r) => setTimeout(r, 5000)); } } };
    inflight = up().then(() => {
      loaded += docs.length;
      if (!PER_CATEGORY && !BIGGEST) fs.writeFileSync(STATE, JSON.stringify({ lastId: String(docs[docs.length - 1].id), at: new Date().toISOString() }));
      if (loaded % 20_000 < BATCH) {
        const rate = loaded / ((Date.now() - t0) / 1000);
        console.log(`${loaded.toLocaleString()} loaded · ${Math.round(rate)}/s · last id ${String(docs[docs.length - 1].id)}`);
      }
    });
  };
  for await (const doc of source()) {
    batch.push(toSolrDoc(doc as Parameters<typeof toSolrDoc>[0]));
    if (batch.length >= BATCH) { await send(batch); batch = []; }
  }
  if (batch.length) await send(batch);
  if (inflight) await inflight;
  await solrCommit();
  await client.close();
  console.log(`Done: ${loaded.toLocaleString()} added in ${Math.round((Date.now() - t0) / 1000)} s. Solr now has ${(await solrCount()).toLocaleString()} companies.`);
}

main().catch((e) => { console.error(String(e instanceof Error ? e.message : e).replace(/\/\/[^@]*@/, "//***@")); process.exit(1); });
