/*
 * Speed test for Harvest Search on Solr (local or any SOLR_URL), using the app's own query builder.
 *
 *   npx tsx scripts/solr-benchmark.ts            (SOLR_URL defaults to http://localhost:8983/solr)
 *
 * For each search: the first run after a cache flush ("cold") and the median of 5 repeats ("warm"), plus deep
 * paging and 10 searches at once. Times are Solr's own QTime and the full round trip.
 */
import { solrParams } from "../src/lib/search/solr";
import type { HarvestCriteria } from "../src/lib/search/harvest-criteria";

process.env.SOLR_URL ||= "http://localhost:8983/solr";
const BASE = `${process.env.SOLR_URL.replace(/\/+$/, "")}/${process.env.SOLR_COLLECTION || "companies"}`;

const base: HarvestCriteria = { industries: [], countries: [], empMin: null, empMax: null, revMin: null, revMax: null, tech: [], terms: [], ignored: [], unknownLocations: [], excludeJunk: true };
const FINTECH = ["fintech", "payment gateway", "payment processing", "cross-border payments", "b2b payments", "embedded finance", "open banking", "core banking", "banking software", "lending platform", "loan origination", "card issuing", "BNPL", "neobank", "wealthtech", "regtech", "insurtech", "KYC", "fraud prevention", "treasury management", "paytech"];
const CASES: Array<[string, HarvestCriteria]> = [
  ["No filters (biggest first)", { ...base }],
  ["Industry + country (Software Development, India)", { ...base, industries: ["Software Development"], countries: ["IN"] }],
  ["One category word (hospital)", { ...base, terms: ["hospital"] }],
  ["4 categories + revenue + size", { ...base, terms: ["payment gateway", "payroll", "CRM", "e-commerce platform"], revMin: 1e6, revMax: 1e8, empMin: 51, empMax: 1000 }],
  ["Thyleads ICP (21 terms, boosts, excludes, HQ not IN)", { ...base, terms: FINTECH, boostTerms: ["saas", "b2b", "api", "platform", "enterprise", "infrastructure"], excludeTerms: ["bank", "credit union", "sales agency", "lead generation", "call center", "staffing"], industries: ["Financial Services", "Software Development", "IT Services and IT Consulting", "Technology; Information and Internet", "Capital Markets", "Insurance"], excludeCountries: ["IN"], avoidStaffIn: ["IN"], empMin: 11, empMax: 1000 }],
  ["Broad word, no filters (software)", { ...base, terms: ["software"] }],
];

async function select(params: URLSearchParams) {
  const t = Date.now();
  const r = await fetch(`${BASE}/select`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: params.toString() });
  const j = (await r.json()) as { responseHeader?: { QTime?: number }; response?: { numFound?: number }; error?: { msg?: string } };
  if (!r.ok) throw new Error(j.error?.msg || `HTTP ${r.status}`);
  return { qtime: j.responseHeader?.QTime ?? -1, wall: Date.now() - t, found: j.response?.numFound ?? 0 };
}
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
// Solr caches results; a new searcher (commit with openSearcher) drops them, so the next query is "cold".
const flush = () => fetch(`${BASE}/update?commit=true&openSearcher=true&wt=json`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });

async function main() {
  const total = await select(new URLSearchParams({ q: "*:*", rows: "0", wt: "json" }));
  console.log(`Solr: ${total.found.toLocaleString()} companies\n`);
  console.log("Search".padEnd(56), "matches".padStart(10), "cold ms".padStart(9), "warm ms".padStart(9), "page 20 ms".padStart(11));
  for (const [label, c] of CASES) {
    await flush();
    const cold = await select(solrParams(c, 0, 50));
    const warm: number[] = [];
    for (let i = 0; i < 5; i++) warm.push((await select(solrParams(c, 0, 50))).wall);
    const deep = await select(solrParams(c, 950, 50)); // page 20 (results 951-1000)
    console.log(label.padEnd(56), cold.found.toLocaleString().padStart(10), String(cold.wall).padStart(9), String(median(warm)).padStart(9), String(deep.wall).padStart(11));
  }
  // 10 different searches at the same time (e.g. 10 people searching at once), after a flush.
  await flush();
  const t = Date.now();
  const many = await Promise.all(CASES.concat(CASES.slice(0, 4)).map(([, c], i) => select(solrParams({ ...c, empMin: c.empMin ?? i }, 0, 50))));
  console.log(`\n10 searches at once (cold): all done in ${Date.now() - t} ms (slowest ${Math.max(...many.map((m) => m.wall))} ms)`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
