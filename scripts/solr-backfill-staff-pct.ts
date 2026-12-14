/*
 * One-off: add the per-country staff share fields (staff_pct_<CC>_i) to companies already in Solr, so the
 * Workforce location "minimum share of staff" filter (e.g. at least 50% in India) can check the percentage.
 * New and changed companies get the fields from the live Solr sync; this covers companies indexed before.
 *
 *   SOLR_URL=... [SOLR_COLLECTION=companies SOLR_USER=... SOLR_PASSWORD=...] npx tsx scripts/solr-backfill-staff-pct.ts
 *   ... --mongo 10.160.0.72:27017     # Mongo host (default 127.0.0.1:27018, the SSH tunnel)
 *   ... --dry-run                     # count what would be sent, write nothing
 *
 * Reads HARVEST_MONGO_URI from .env.local (read-only on MongoDB). Sends the whole company document again (same id,
 * replaced, exactly what the live sync sends), only for companies with a country holding 10%+ of staff.
 * Goes country by country through the { workforce.topCountry } index; finished countries are kept in
 * .solr-backfill-staff-pct.json (git-ignored), so a stopped run continues.
 * Until a company is backfilled, the filter still matches it on the 10% list, so nothing is lost meanwhile.
 */
import fs from "node:fs";
import path from "node:path";
import { MongoClient } from "mongodb";
import { SOLR_SOURCE_FIELDS, solrCommit, solrConfigured, solrUpsert, toSolrDoc } from "../src/lib/search/solr";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const DRY = process.argv.includes("--dry-run");
const MONGO_HOST = arg("mongo") || "127.0.0.1:27018";
const STATE = path.join(process.cwd(), ".solr-backfill-staff-pct.json");
const BATCH = 1000;

const readState = (): { done: string[] } => { try { return { done: [], ...JSON.parse(fs.readFileSync(STATE, "utf8")) }; } catch { return { done: [] }; } };
const writeState = (s: { done: string[] }) => fs.writeFileSync(STATE, JSON.stringify(s));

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

type Dist = { workforce?: { distribution?: Array<{ country?: string; pct?: number }> } };
const hasShare = (d: Dist) => (d.workforce?.distribution || []).some((x) => !!x.country && /^[A-Z]{2}$/.test(x.country) && (x.pct || 0) >= 10);

async function main() {
  if (!DRY && !solrConfigured()) throw new Error("Set SOLR_URL (and SOLR_COLLECTION / SOLR_USER / SOLR_PASSWORD if needed) to the Solr to update.");
  const client = await MongoClient.connect(mongoUri(), { serverSelectionTimeoutMS: 30_000, socketTimeoutMS: 600_000 });
  const coll = client.db().collection("master_companies");
  const projection = Object.fromEntries(SOLR_SOURCE_FIELDS.split(" ").map((f) => [f, 1]));
  const state = readState();
  const countries = (await coll.distinct("workforce.topCountry")).map(String).filter((c) => c && !state.done.includes(c));
  console.log(`${countries.length} top countries to go${state.done.length ? ` (${state.done.length} already done)` : ""}${DRY ? ", dry run" : ""}.`);

  let sent = 0;
  for (const cc of countries) {
    let batch: Array<Record<string, unknown>> = [];
    let n = 0;
    const flush = async () => { if (batch.length && !DRY) await solrUpsert(batch, 60_000); n += batch.length; batch = []; };
    for await (const doc of coll.find({ "workforce.topCountry": cc }, { projection, batchSize: BATCH }).hint({ "workforce.topCountry": 1 })) {
      if (!hasShare(doc as Dist)) continue;
      batch.push(toSolrDoc(doc as Parameters<typeof toSolrDoc>[0]));
      if (batch.length >= BATCH) await flush();
    }
    await flush();
    sent += n;
    state.done.push(cc);
    if (!DRY) writeState(state);
    console.log(`${cc}: ${n.toLocaleString()} companies (${sent.toLocaleString()} in total)`);
  }
  if (!DRY) await solrCommit();
  await client.close();
  console.log(DRY ? `Would send ${sent.toLocaleString()} companies.` : `Done: ${sent.toLocaleString()} companies updated.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
