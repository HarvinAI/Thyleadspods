import { connectHarvestDB, harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";

// Workforce finder: where each harvested company's employees actually are, from Blitz "Company Distribution by
// Country" (POST /v2/enrichment/company-distribution-by-country, input: the company's LinkedIn URL). Saved on the
// company as `workforce` (see the schema in models/master-company.ts). Many companies are registered in one
// country but staffed in another; `hqMismatch` flags them.
// Cost: 1 Blitz record per company found, 0 when Blitz doesn't know it. Records come from the same monthly
// allowance as the harvest, so it is bounded three ways: a daily cap set on the page (default 5,000/UTC day),
// the harvest reserve (BLITZ_HARVEST_RESERVE, default 20,000: stops when Blitz reports fewer left), and a full
// stop on 402 (allowance used up). Scope: companies whose HQ country is known and not excluded (default: India
// excluded), optionally with a minimum LinkedIn employee count. Each company is fetched once, then refreshed
// after REFRESH_DAYS. Rate: BLITZ_WORKFORCE_RPS requests/second (default 3; Blitz limits each endpoint
// separately, so this doesn't slow the harvest). WORKFORCE_FINDER=off on the server switches it off.

const META = "harvest_meta";
const META_ID = "workforce_finder";
const URL = "https://api.blitz-api.ai/v2/enrichment/company-distribution-by-country";
const BATCH = 50;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 3600_000;
const REFRESH_DAYS = 180;
const KEEP_COUNTRIES = 15;
const MIN_FOR_MISMATCH = 5; // known-location employees needed before calling a company "mismatched"
export const DEFAULT_DAILY_CAP = 5_000;
const MAX_DAILY_CAP = 1_000_000;

const apiKey = () => (process.env.BLITZ_API_KEY || "").trim();
const rps = () => Math.max(0.2, Math.min(20, Number(process.env.BLITZ_WORKFORCE_RPS) || 3));
const reserve = () => Math.max(0, Number(process.env.BLITZ_HARVEST_RESERVE) || 20_000);
export const workforceFinderEnabled = () => (process.env.WORKFORCE_FINDER || "on").toLowerCase() !== "off";
const today = () => new Date().toISOString().slice(0, 10);

type Counts = { found?: number; not_found?: number; failed?: number; mismatch?: number };
export type WorkforceState = {
  status: "idle" | "running" | "paused";
  waiting: "" | "done" | "daily_cap"; // running but nothing to do: queue empty, or today's cap reached
  dailyCap: number;
  minEmployees: number;
  excludeCountries: string[];
  day: string;
  usedToday: number;
  recordsUsed: number;
  checked: number;
  counts: Counts;
  recordsRemaining: number | null;
  nextResetAt: string;
  lastBatchAt: Date | null;
  updatedBy: string;
  error: string;
};
const EMPTY: WorkforceState = { status: "idle", waiting: "", dailyCap: DEFAULT_DAILY_CAP, minEmployees: 0, excludeCountries: ["IN"], day: "", usedToday: 0, recordsUsed: 0, checked: 0, counts: {}, recordsRemaining: null, nextResetAt: "", lastBatchAt: null, updatedBy: "", error: "" };

async function meta() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db.collection<WorkforceState & { _id: string }>(META);
}

const cleanCountries = (v: unknown): string[] => Array.from(new Set((Array.isArray(v) ? v : String(v || "").split(/[\s,]+/)).map((x) => String(x).trim().toUpperCase()).filter((x) => /^[A-Z]{2}$/.test(x)))).slice(0, 50);
const clampCap = (v: unknown) => Math.max(1, Math.min(MAX_DAILY_CAP, Math.round(Number(v) || DEFAULT_DAILY_CAP)));
const clampMin = (v: unknown) => Math.max(0, Math.min(1_000_000, Math.round(Number(v) || 0)));

// Companies in scope. HQ country must be known: a company with no HQ country can't be "registered in one
// country, staffed in another", and leaving it out keeps "non-Indian" exact.
function scope(st: Pick<WorkforceState, "excludeCountries" | "minEmployees">): Record<string, unknown> {
  const q: Record<string, unknown> = { "hq.countryCode": { $gt: "", $nin: st.excludeCountries }, linkedinUrl: { $gt: "" } };
  if (st.minEmployees > 0) q.employeesOnLinkedin = { $gte: st.minEmployees };
  return q;
}
const queues = (st: WorkforceState, now: Date) => [
  { ...scope(st), "workforce.fetchedAt": null },
  { ...scope(st), "workforce.status": "failed", "workforce.retryAt": { $lte: now } },
  { ...scope(st), "workforce.fetchedAt": { $lt: new Date(now.getTime() - REFRESH_DAYS * 86400_000) }, "workforce.status": { $ne: "failed" } },
];

// ---------- status / control ----------

let remainingCache: { at: number; key: string; value: number } | null = null;
let counting: Promise<void> | null = null;
function remaining(st: WorkforceState): number | null {
  const key = JSON.stringify([st.excludeCountries, st.minEmployees]);
  if ((!remainingCache || remainingCache.key !== key || Date.now() - remainingCache.at > 120_000) && !counting) {
    counting = (async () => {
      const MC = await masterCompanies();
      const value = await MC.countDocuments({ ...scope(st), "workforce.fetchedAt": null }).maxTimeMS(60_000).catch(() => null);
      if (value !== null) remainingCache = { at: Date.now(), key, value };
    })().catch(() => undefined).finally(() => { counting = null; });
  }
  return remainingCache && remainingCache.key === key ? remainingCache.value : null;
}

export async function workforceStatus() {
  const MC = await masterCompanies();
  const doc = await (await meta()).findOne({ _id: META_ID });
  const { _id, ...st } = { ...EMPTY, ...(doc || {}), _id: META_ID };
  void _id;
  if (st.day !== today()) st.usedToday = 0;
  type R = { name?: string; domain?: string; hq?: { countryCode?: string }; workforce?: { total?: number; topCountry?: string; topShare?: number; hqShare?: number; distribution?: Array<{ country: string; pct: number }> } };
  const recent = await MC.find({ "workforce.hqMismatch": true }).sort({ "workforce.fetchedAt": -1 }).limit(12)
    .select("name domain hq.countryCode workforce.total workforce.topCountry workforce.topShare workforce.hqShare workforce.distribution").lean<R[]>().maxTimeMS(10_000).catch(() => [] as R[]);
  return {
    enabled: workforceFinderEnabled(), keySet: !!apiKey(), reserve: reserve(), state: st, remaining: remaining(st as WorkforceState),
    recent: recent.map((r) => ({
      name: r.name || "", domain: r.domain || "", hq: r.hq?.countryCode || "", total: r.workforce?.total ?? null, top: r.workforce?.topCountry || "", topShare: r.workforce?.topShare ?? null, hqShare: r.workforce?.hqShare ?? null,
      spread: (r.workforce?.distribution || []).filter((d) => d.country !== "unknown").slice(0, 4).map((d) => `${d.country} ${Math.round(d.pct)}%`).join(" · "),
    })),
  };
}

export async function startWorkforce(actor: string, opts: { dailyCap?: unknown; minEmployees?: unknown; excludeCountries?: unknown }) {
  const set: Record<string, unknown> = { status: "running", waiting: "", error: "", updatedBy: actor };
  if (opts.dailyCap !== undefined) set.dailyCap = clampCap(opts.dailyCap);
  if (opts.minEmployees !== undefined) set.minEmployees = clampMin(opts.minEmployees);
  if (opts.excludeCountries !== undefined) set.excludeCountries = cleanCountries(opts.excludeCountries);
  await (await meta()).updateOne({ _id: META_ID }, [{ $set: { ...set,
    dailyCap: set.dailyCap ?? { $ifNull: ["$dailyCap", DEFAULT_DAILY_CAP] },
    minEmployees: set.minEmployees ?? { $ifNull: ["$minEmployees", 0] },
    excludeCountries: set.excludeCountries ?? { $ifNull: ["$excludeCountries", ["IN"]] },
    checked: { $ifNull: ["$checked", 0] }, recordsUsed: { $ifNull: ["$recordsUsed", 0] }, counts: { $ifNull: ["$counts", {}] },
  } }], { upsert: true });
}
export async function pauseWorkforce(actor: string, reason = "") {
  await (await meta()).updateOne({ _id: META_ID }, { $set: { status: "paused", waiting: "", updatedBy: actor, ...(reason ? { error: reason } : {}) } });
}
export async function setWorkforceSettings(actor: string, opts: { dailyCap?: unknown; minEmployees?: unknown; excludeCountries?: unknown }) {
  const set: Record<string, unknown> = { updatedBy: actor, waiting: "" };
  if (opts.dailyCap !== undefined) set.dailyCap = clampCap(opts.dailyCap);
  if (opts.minEmployees !== undefined) set.minEmployees = clampMin(opts.minEmployees);
  if (opts.excludeCountries !== undefined) set.excludeCountries = cleanCountries(opts.excludeCountries);
  await (await meta()).updateOne({ _id: META_ID }, { $set: set, $setOnInsert: { status: "idle" } }, { upsert: true });
}

// ---------- one company ----------

type Dist = { country?: string; count?: number; percentage_ratio?: number };
export type DistributionResponse = Resp;
type Resp = { found?: boolean; total_employees?: number; distribution?: Dist[]; message?: string; fair_usage?: { records_used?: number; records_remaining?: number; next_reset_at?: string } };

export async function fetchDistribution(linkedinUrl: string): Promise<{ status: number; json: Resp | null }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const r = await fetch(URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey() },
      body: JSON.stringify({ company_linkedin_url: linkedinUrl }),
      signal: ctrl.signal,
      cache: "no-store",
    });
    return { status: r.status, json: (await r.json().catch(() => null)) as Resp | null };
  } catch (e) {
    return { status: 0, json: { message: e instanceof Error ? (e.name === "AbortError" ? "Blitz did not respond in time" : e.message) : "Network error" } };
  } finally {
    clearTimeout(t);
  }
}

// Shapes Blitz's answer into what's stored. Shares (topShare, hqShare) are of employees whose country is known;
// `distribution[].pct` is Blitz's own percentage of all employees (including "unknown").
export function summarise(json: Resp, hqCountry: string) {
  const rows = (json.distribution || [])
    .map((d) => ({ country: String(d.country || "unknown").toUpperCase() === "UNKNOWN" ? "unknown" : String(d.country || "").toUpperCase(), count: Math.max(0, Number(d.count) || 0), pct: Math.round((Number(d.percentage_ratio) || 0) * 100) / 100 }))
    .filter((d) => d.country)
    .sort((a, b) => b.count - a.count);
  const known = rows.filter((d) => d.country !== "unknown");
  const knownTotal = known.reduce((s, d) => s + d.count, 0);
  const total = Number(json.total_employees) || rows.reduce((s, d) => s + d.count, 0);
  const top = known[0];
  const hq = (hqCountry || "").toUpperCase();
  const hqRow = known.find((d) => d.country === hq);
  const share = (n: number) => (knownTotal ? Math.round((n / knownTotal) * 1000) / 10 : 0);
  return {
    status: "found" as const,
    total,
    knownTotal,
    unknownShare: total ? Math.round(((total - knownTotal) / total) * 1000) / 10 : 0,
    topCountry: top?.country || "",
    topShare: top ? share(top.count) : 0,
    hqShare: hqRow ? share(hqRow.count) : 0,
    hqMismatch: !!top && !!hq && knownTotal >= MIN_FOR_MISMATCH && top.country !== hq,
    countries: known.length,
    distribution: rows.slice(0, KEEP_COUNTRIES),
  };
}

// ---------- loop ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tick(): Promise<number> {
  if (!harvestDbConfigured()) return 60_000;
  const m = await meta();
  const doc = await m.findOne({ _id: META_ID });
  if (doc?.status !== "running") return 10_000;
  const st: WorkforceState = { ...EMPTY, ...doc };
  if (!apiKey()) {
    await pauseWorkforce("system", "BLITZ_API_KEY isn't set on the server.");
    return 60_000;
  }
  const day = today();
  if (st.day !== day) { await m.updateOne({ _id: META_ID }, { $set: { day, usedToday: 0 } }); st.day = day; st.usedToday = 0; }
  const room = st.dailyCap - st.usedToday;
  if (room <= 0) {
    if (st.waiting !== "daily_cap") await m.updateOne({ _id: META_ID }, { $set: { waiting: "daily_cap" } });
    return 60_000; // a raised limit is picked up within a minute
  }

  const MC = await masterCompanies();
  const now = new Date();
  type Row = { _id: unknown; linkedinUrl: string; hq?: { countryCode?: string }; workforce?: { attempts?: number; status?: string } };
  let batch: Row[] = [];
  for (const q of queues(st, now)) {
    batch = await MC.find(q).limit(Math.min(BATCH, room)).select("linkedinUrl hq.countryCode workforce.attempts workforce.status").lean<Row[]>();
    if (batch.length) break;
  }
  if (batch.length === 0) {
    if (st.waiting !== "done") await m.updateOne({ _id: META_ID }, { $set: { waiting: "done", lastBatchAt: now } });
    return 300_000;
  }

  const gap = 1000 / rps();
  const counts: Counts = {};
  let used = 0;
  let checked = 0;
  let lastUsage: Resp["fair_usage"] | undefined;
  let stop = "";
  let backoff = 0;
  const ops: Array<Record<string, unknown>> = [];
  for (const c of batch) {
    const t0 = Date.now();
    const { status, json } = await fetchDistribution(c.linkedinUrl);
    if (json?.fair_usage) lastUsage = json.fair_usage;
    if (status === 200 && json) {
      checked += 1;
      if (json.found === false) {
        counts.not_found = (counts.not_found || 0) + 1;
        ops.push({ updateOne: { filter: { _id: c._id }, update: { $set: { workforce: { status: "not_found", fetchedAt: new Date(), attempts: 0 } } } } });
      } else {
        const w = summarise(json, c.hq?.countryCode || "");
        used += typeof json.fair_usage?.records_used === "number" ? json.fair_usage.records_used : 1;
        counts.found = (counts.found || 0) + 1;
        if (w.hqMismatch) counts.mismatch = (counts.mismatch || 0) + 1;
        ops.push({ updateOne: { filter: { _id: c._id }, update: { $set: { workforce: { ...w, fetchedAt: new Date(), attempts: 0 } } } } });
      }
      const left = json.fair_usage?.records_remaining;
      if (typeof left === "number" && left < reserve()) { stop = `Paused: Blitz has ${left.toLocaleString()} records left this cycle (reserve ${reserve().toLocaleString()} is kept for live lists).${json.fair_usage?.next_reset_at ? ` Resets ${json.fair_usage.next_reset_at}.` : ""}`; break; }
      if (st.usedToday + used >= st.dailyCap) break;
    } else if (status === 402) {
      stop = `Paused: Blitz records for this cycle are used up. ${json?.message || ""}`.trim(); break;
    } else if (status === 401 || status === 403) {
      stop = "Paused: Blitz rejected the API key (BLITZ_API_KEY)."; break;
    } else if (status === 429) {
      backoff = 10_000; break;
    } else {
      // 4xx for this company (e.g. a URL Blitz won't take) or a temporary error: retry later, up to MAX_ATTEMPTS.
      checked += 1;
      counts.failed = (counts.failed || 0) + 1;
      const attempts = (c.workforce?.attempts || 0) + 1;
      const final = attempts >= MAX_ATTEMPTS || status === 400 || status === 404 || status === 422;
      ops.push({ updateOne: { filter: { _id: c._id }, update: { $set: { "workforce.status": "failed", "workforce.attempts": attempts, "workforce.retryAt": final ? null : new Date(Date.now() + RETRY_MS), "workforce.error": `${status || "network"}: ${json?.message || "error"}`.slice(0, 200), "workforce.fetchedAt": new Date() } } } });
    }
    const spent = Date.now() - t0;
    if (spent < gap) await sleep(gap - spent);
  }
  if (ops.length) await MC.bulkWrite(ops as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  const inc: Record<string, number> = { usedToday: used, recordsUsed: used, checked };
  for (const [k, v] of Object.entries(counts)) inc[`counts.${k}`] = v || 0;
  const set: Record<string, unknown> = { waiting: "", lastBatchAt: new Date(), error: stop };
  if (lastUsage?.records_remaining !== undefined) set.recordsRemaining = lastUsage.records_remaining;
  if (lastUsage?.next_reset_at) set.nextResetAt = lastUsage.next_reset_at;
  if (stop) set.status = "paused";
  await m.updateOne({ _id: META_ID }, { $inc: inc, $set: set });
  if (remainingCache) remainingCache.value = Math.max(0, remainingCache.value - checked);
  return backoff || 500;
}

let started = false;
export function startWorkforceWorker() {
  if (started) return;
  started = true;
  void (async () => {
    for (;;) {
      let wait = 10_000;
      try {
        wait = await tick();
      } catch (e) {
        console.error("[workforce-finder]", e instanceof Error ? e.message : e);
        await meta().then((m) => m.updateOne({ _id: META_ID }, { $set: { error: e instanceof Error ? e.message.slice(0, 300) : String(e) } })).catch(() => undefined);
        wait = 30_000;
      }
      await sleep(wait);
    }
  })();
}
