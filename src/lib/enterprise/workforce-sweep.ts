import { Types } from "mongoose";
import { connectHarvestDB, harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { blitzSearch, canonicalLinkedin, storeCompanies } from "@/lib/enterprise/blitz-harvest";
import { MAX_EMPLOYEES, sliceFilters, sliceLabel, splitSlice, type CountrySlice } from "@/lib/enterprise/country-harvest";
import { fetchDistribution, summarise, type DistributionResponse } from "@/lib/enterprise/workforce-finder";

// Workforce sweep: the workforce (which countries the staff are in) of every company with its HQ in one country
// (default US), saved on the company in master_companies. Two phases, biggest companies first in each:
//   A. "db": companies of that country ALREADY in the harvest database, by LinkedIn employee count (highest first,
//      companies without a count last): only the workforce call, 1 Blitz record each (no search needed).
//   B. "search": Blitz company search (1 record per result) in employee bands: 501+, 401-500, 301-400, 201-300,
//      101-200, then 10 at a time (91-100 ... 11-20), then 1-10. Each page is saved to master_companies
//      (storeCompanies: upsert by LinkedIn URL, so existing companies are updated and new ones inserted), then the
//      workforce of each company on it is fetched unless already fresh (so companies done in phase A cost only
//      the search record). A band is finished before the next one starts; a band over the per-search cap
//      (BLITZ_SEARCH_CAP, default 500,000 on Blitz Scale) is split by employee count, industry and founded year.
// Workforce: Blitz Company Distribution by Country, 1 record when found, 0 when Blitz doesn't know the company.
// Up to WF_PARALLEL calls run at once, capped at BLITZ_SWEEP_WORKFORCE_RPS per second (default 20; Blitz Scale
// allows 25 per endpoint, the rest is left for live lists). At most 2 attempts per company, then it's saved as
// not_found or failed for good. A company fetched within `refreshDays` is skipped (0 = always refetch).
// Bounded by a daily record limit (default 1,000,000, both calls count), the harvest reserve (BLITZ_HARVEST_RESERVE:
// stops when Blitz reports fewer records left) and a full stop on 402 or a rejected key.
// Order and pausing: step 1 ("db") and each band ("b0", "b1"...) can be paused on their own or moved to the front of
// the queue (`order`). The sweep works on the first unpaused, unfinished one; when every unfinished one is paused it
// waits (no records spent). Defaults: step 1, then the bands biggest first.
// State lives in harvest_meta (_id "workforce_sweep"). WORKFORCE_SWEEP=off on the server switches the worker off.

const META = "harvest_meta";
const META_ID = "workforce_sweep";
const SEARCH_PAGE = 1000; // Blitz's max results per page (Start and Scale)
const DB_BATCH = 1000;
const WF_PARALLEL = 15;
const MAX_ATTEMPTS = 2; // workforce attempts per company
const REFRESH_DEFAULT = 30;
export const SWEEP_DAILY_CAP = 1_000_000;
const MAX_DAILY_CAP = 2_000_000;

const apiKey = () => (process.env.BLITZ_API_KEY || "").trim();
const searchCap = () => Math.max(1_000, Math.min(500_000, Number(process.env.BLITZ_SEARCH_CAP) || 500_000));
const workforceRps = () => Math.max(1, Math.min(25, Number(process.env.BLITZ_SWEEP_WORKFORCE_RPS) || 20));
const reserve = () => Math.max(0, Number(process.env.BLITZ_HARVEST_RESERVE) || 20_000);
export const workforceSweepEnabled = () => (process.env.WORKFORCE_SWEEP || "on").toLowerCase() !== "off";
const today = () => new Date().toISOString().slice(0, 10);

// Employee bands, biggest first, inclusive and non-overlapping, cut at minEmployees.
export function sweepBands(minEmployees: number): Array<[number, number]> {
  const all: Array<[number, number]> = [[501, MAX_EMPLOYEES], [401, 500], [301, 400], [201, 300], [101, 200]];
  for (let hi = 100; hi > 10; hi -= 10) all.push([hi - 9, hi]);
  all.push([1, 10]);
  const min = Math.max(1, Math.round(minEmployees) || 1);
  return all.filter(([, hi]) => hi >= min).map(([lo, hi]) => [Math.max(lo, min), hi]);
}
export const bandLabel = ([lo, hi]: [number, number]) => (hi >= MAX_EMPLOYEES ? `${lo}+ employees` : lo === hi ? `${lo} employees` : `${lo}-${hi} employees`);

type SweepSlice = CountrySlice & { band: number };
type DbCursor = { emp: number | null; id: string };
type Counts = {
  companies?: number; inserted?: number; updated?: number; noLinkedin?: number; dbChecked?: number;
  found?: number; notFound?: number; failed?: number; skippedFresh?: number; missed?: number; mismatch?: number;
};
export type SweepState = {
  status: "idle" | "running" | "paused" | "done";
  waiting: "" | "daily_cap" | "all_paused";
  phase: "db" | "search"; // what the last step worked on (display only)
  dbDone: boolean;
  paused: string[]; // keys of paused rows: "db", "b0", "b1"...
  order: string[]; // queue order of rows; the first unpaused, unfinished one is worked on
  country: string; minEmployees: number; refreshDays: number; dailyCap: number;
  dbCursor: DbCursor | null; dbTotal: number | null;
  bands: Array<[number, number]>;
  slices: SweepSlice[];
  day: string; usedToday: number; recordsUsed: number; searchRecords: number; workforceRecords: number;
  counts: Counts;
  top: Record<string, number>; // companies by the country most of their staff are in
  recordsRemaining: number | null; nextResetAt: string;
  startedAt: Date | null; finishedAt: Date | null; lastStepAt: Date | null;
  updatedBy: string; error: string;
};
const EMPTY: SweepState = {
  status: "idle", waiting: "", phase: "db", dbDone: false, paused: [], order: [], country: "US", minEmployees: 1, refreshDays: REFRESH_DEFAULT, dailyCap: SWEEP_DAILY_CAP,
  dbCursor: null, dbTotal: null, bands: [], slices: [],
  day: "", usedToday: 0, recordsUsed: 0, searchRecords: 0, workforceRecords: 0, counts: {}, top: {},
  recordsRemaining: null, nextResetAt: "", startedAt: null, finishedAt: null, lastStepAt: null, updatedBy: "", error: "",
};

async function meta() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db.collection<SweepState & { _id: string }>(META);
}
// A step's writes go only to the sweep it started on: if the sweep was restarted (new country or lowest band)
// while the step ran, they match nothing. Writing into the new sweep's slices by index padded its list with nulls.
const ours = (st: Pick<SweepState, "startedAt">) => ({ _id: META_ID, startedAt: st.startedAt ?? null });
async function load(): Promise<SweepState> {
  const doc = await (await meta()).findOne({ _id: META_ID });
  const { _id, ...rest } = { ...EMPTY, ...(doc || {}), _id: META_ID };
  void _id;
  const st = rest as SweepState;
  // A slot that isn't a slice (a null, or a stray write from a replaced sweep) is kept as an inert placeholder:
  // dropping it would shift the indexes that `parent` / `children` point at.
  st.slices = (st.slices || []).map((x) => (x && typeof x.band === "number" && Array.isArray(x.emp) ? x : ({ band: -1, state: "done", total: 0, fetched: 0, cursor: null, parent: -1, emp: [0, 0] } as unknown as SweepSlice)));
  // Docs from before per-row control: step 1 was finished when the phase had moved on to search.
  if (doc && doc.dbDone === undefined) st.dbDone = doc.phase === "search";
  st.order = queue(st);
  return st;
}

// Row keys in queue order: the saved order first, then any rows it doesn't list yet, in the default order.
const rowKeys = (st: Pick<SweepState, "bands">) => ["db", ...st.bands.map((_, i) => `b${i}`)];
function queue(st: Pick<SweepState, "bands" | "order">): string[] {
  const all = rowKeys(st);
  return [...(st.order || []).filter((k) => all.includes(k)), ...all.filter((k) => !(st.order || []).includes(k))];
}
const bandFinished = (st: SweepState, band: number) => {
  const mine = st.slices.filter((x) => x.band === band);
  return mine.length > 0 && mine.every((x) => x.state === "done" || x.state === "split");
};
const rowFinished = (st: SweepState, key: string) => (key === "db" ? st.dbDone : bandFinished(st, Number(key.slice(1))));
// The row to work on: first in the queue that's neither paused nor finished; null when none.
function nextRow(st: SweepState): string | null {
  return queue(st).find((k) => !st.paused.includes(k) && !rowFinished(st, k)) ?? null;
}

const cleanCountry = (v: unknown) => (/^[A-Za-z]{2}$/.test(String(v || "").trim()) ? String(v).trim().toUpperCase() : "US");
const clampCap = (v: unknown) => Math.max(1, Math.min(MAX_DAILY_CAP, Math.round(Number(v) || SWEEP_DAILY_CAP)));
const clampMin = (v: unknown) => Math.max(1, Math.min(MAX_EMPLOYEES, Math.round(Number(v) || 1)));
const clampRefresh = (v: unknown) => (v === "" || v === undefined || v === null ? REFRESH_DEFAULT : Math.max(0, Math.min(3650, Math.round(Number(v) || 0))));

// The next slice of a band (or of the lowest unfinished band); count before walking, oldest first.
function nextSlice(slices: SweepSlice[], band?: number): number {
  let best = -1;
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    if (s.state !== "count" && s.state !== "walk") continue;
    if (band !== undefined && s.band !== band) continue;
    if (best < 0) { best = i; continue; }
    const b = slices[best];
    if (s.band < b.band || (s.band === b.band && s.state === "count" && b.state === "walk")) best = i;
  }
  return best;
}

// Phase A scope: companies of the country in the harvest DB that have a LinkedIn URL (the workforce call needs it).
const dbScope = (st: Pick<SweepState, "country" | "minEmployees">): Record<string, unknown> => ({
  "hq.countryCode": st.country, linkedinUrl: { $gt: "" }, ...(st.minEmployees > 1 ? { employeesOnLinkedin: { $gte: st.minEmployees } } : {}),
});
const dbLabel = (c: DbCursor | null) => (!c ? "companies already in the database, biggest first" : c.emp === null ? "companies already in the database without an employee count" : `companies already in the database: ${c.emp.toLocaleString("en-US")} employees and below`);

// ---------- status / control ----------

export async function sweepStatus() {
  const st = await load();
  if (st.day !== today()) st.usedToday = 0;
  const bands = st.bands.map((b, i) => {
    const mine = st.slices.filter((s) => s.band === i);
    const root = st.slices[i];
    const fetched = mine.filter((s) => s.state !== "split").reduce((sum, s) => sum + (s.fetched || 0), 0);
    const finished = mine.length > 0 && mine.every((s) => s.state === "done" || s.state === "split");
    const capped = mine.filter((s) => s.capped).reduce((sum, s) => sum + Math.max(0, (s.total || 0) - searchCap()), 0);
    const key = `b${i}`;
    return { key, label: bandLabel(b), total: root?.total ?? null, fetched, finished, started: mine.some((s) => s.total !== null), unreachable: capped, paused: st.paused.includes(key), position: st.order.indexOf(key) };
  });
  const row = nextRow(st);
  const i = row && row !== "db" ? nextSlice(st.slices, Number(row.slice(1))) : -1;
  const { slices, dbCursor, ...rest } = st;
  void slices;
  return {
    enabled: workforceSweepEnabled(), keySet: !!apiKey(), reserve: reserve(), parallel: WF_PARALLEL, rps: workforceRps(),
    state: { ...rest, current: row === "db" ? dbLabel(dbCursor) : i >= 0 ? sliceLabel(st.slices[i]) : "", currentRow: st.status === "running" ? row : null },
    db: { key: "db", total: st.dbTotal, checked: st.counts.dbChecked || 0, finished: st.dbDone, paused: st.paused.includes("db"), position: st.order.indexOf("db") },
    bands,
  };
}

type Opts = { country?: unknown; minEmployees?: unknown; refreshDays?: unknown; dailyCap?: unknown };

// Start or resume. A new country or lowest band (or a finished sweep) starts over from phase A.
export async function startSweep(actor: string, opts: Opts) {
  const st = await load();
  const country = opts.country !== undefined ? cleanCountry(opts.country) : st.country;
  const minEmployees = opts.minEmployees !== undefined ? clampMin(opts.minEmployees) : st.minEmployees;
  const fresh = !st.slices.length || st.status === "done" || country !== st.country || minEmployees !== st.minEmployees;
  const set: Record<string, unknown> = {
    status: "running", waiting: "", error: "", updatedBy: actor, country, minEmployees,
    refreshDays: opts.refreshDays !== undefined ? clampRefresh(opts.refreshDays) : st.refreshDays,
    dailyCap: opts.dailyCap !== undefined ? clampCap(opts.dailyCap) : st.dailyCap,
  };
  if (fresh) {
    const bands = sweepBands(minEmployees);
    Object.assign(set, {
      phase: "db", dbCursor: null, dbTotal: null, dbDone: false, paused: [], order: [],
      bands, slices: bands.map((emp, band) => ({ emp, band, state: "count", total: null, fetched: 0, cursor: null, parent: -1 })),
      counts: {}, top: {}, recordsUsed: 0, searchRecords: 0, workforceRecords: 0, startedAt: new Date(), finishedAt: null,
    });
  }
  await (await meta()).updateOne({ _id: META_ID }, { $set: set }, { upsert: true });
  return { restarted: fresh };
}
export async function pauseSweep(actor: string, reason = "") {
  await (await meta()).updateOne({ _id: META_ID }, { $set: { status: "paused", waiting: "", updatedBy: actor, ...(reason ? { error: reason } : {}) } });
}
// Daily limit and refresh window can change while running; country and lowest band apply on the next start.
export async function setSweepSettings(actor: string, opts: Opts) {
  const set: Record<string, unknown> = { updatedBy: actor, waiting: "" };
  if (opts.dailyCap !== undefined) set.dailyCap = clampCap(opts.dailyCap);
  if (opts.refreshDays !== undefined) set.refreshDays = clampRefresh(opts.refreshDays);
  await (await meta()).updateOne({ _id: META_ID }, { $set: set, $setOnInsert: { status: "idle" } }, { upsert: true });
}

// Per-row control. "start": unpause the row and move it to the front of the queue (the sweep switches to it after
// the batch in progress), and run the sweep if it was paused. "pause": skip the row until resumed.
// "pause_all" / "resume_all": every row. Returns an error message, or "" when done.
export async function controlRows(actor: string, action: string, key = ""): Promise<string> {
  const st = await load();
  if (!st.bands.length) return "Start the sweep first.";
  const keys = rowKeys(st);
  if ((action === "start" || action === "pause") && !keys.includes(key)) return "Unknown batch.";
  const set: Record<string, unknown> = { updatedBy: actor, waiting: "" };
  if (action === "start") {
    if (rowFinished(st, key)) return "That batch is already finished.";
    set.paused = st.paused.filter((k) => k !== key);
    set.order = [key, ...queue(st).filter((k) => k !== key)];
    if (st.status !== "running") { set.status = "running"; set.error = ""; }
  } else if (action === "pause") {
    set.paused = Array.from(new Set([...st.paused, key]));
  } else if (action === "pause_all") {
    set.paused = keys;
  } else if (action === "resume_all") {
    set.paused = [];
    if (st.status === "paused") { set.status = "running"; set.error = ""; }
  } else return "Unknown action.";
  await (await meta()).updateOne({ _id: META_ID }, { $set: set });
  return "";
}

// ---------- workforce for a list of companies (parallel, rate limited) ----------

type Item = { url: string; hq: string };
type Usage = DistributionResponse["fair_usage"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One shared pacer: each call takes the next free slot, so all parallel calls together stay under the rate.
let nextSlot = 0;
async function slot() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + 1000 / workforceRps();
  if (at > now) await sleep(at - now);
}

async function workforceFor(items: Item[], st: SweepState, room: number) {
  const MC = await masterCompanies();
  const urls = Array.from(new Set(items.map((x) => x.url).filter(Boolean)));
  const hqOf = new Map(items.map((x) => [x.url, x.hq || st.country]));
  const known = new Map(
    (await MC.find({ linkedinUrl: { $in: urls } }).select("linkedinUrl workforce.fetchedAt workforce.status").lean<Array<{ linkedinUrl: string; workforce?: { fetchedAt?: Date; status?: string } }>>())
      .map((d) => [d.linkedinUrl, d.workforce]),
  );
  const freshAfter = st.refreshDays > 0 ? Date.now() - st.refreshDays * 86400_000 : Infinity;
  const counts: Counts = {};
  const top: Record<string, number> = {};
  const ops: Array<Record<string, unknown>> = [];
  const add = (k: keyof Counts) => { counts[k] = (counts[k] || 0) + 1; };
  let used = 0;
  let usage: Usage;
  let stop = "";
  const todo = urls.filter((url) => {
    const w = known.get(url);
    const fresh = !!w?.fetchedAt && new Date(w.fetchedAt).getTime() > freshAfter && (w.status === "found" || w.status === "not_found");
    if (fresh) add("skippedFresh");
    return !fresh;
  });

  let next = 0;
  const worker = async () => {
    for (;;) {
      const k = next++;
      if (k >= todo.length) return;
      const url = todo[k];
      if (used >= room || stop) { add("missed"); continue; }
      // Up to 2 attempts: a second one only for "not found", rate limiting (429) or a temporary error (5xx/network).
      let status = 0;
      let json: DistributionResponse | null = null;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        await slot();
        ({ status, json } = await fetchDistribution(url));
        if (json?.fair_usage) usage = json.fair_usage;
        const again = attempt < MAX_ATTEMPTS && (status === 429 || status === 0 || status >= 500 || (status === 200 && json?.found === false));
        if (!again) break;
        await sleep(status === 429 ? 2_000 : 500);
      }
      if (status === 200 && json) {
        if (json.found === false) {
          add("notFound");
          ops.push({ updateOne: { filter: { linkedinUrl: url }, update: { $set: { workforce: { status: "not_found", fetchedAt: new Date(), attempts: MAX_ATTEMPTS } } } } });
        } else {
          const sum = summarise(json, hqOf.get(url) || st.country);
          used += typeof json.fair_usage?.records_used === "number" ? json.fair_usage.records_used : 1;
          add("found");
          if (sum.hqMismatch) add("mismatch");
          if (sum.topCountry) top[sum.topCountry] = (top[sum.topCountry] || 0) + 1;
          ops.push({ updateOne: { filter: { linkedinUrl: url }, update: { $set: { workforce: { ...sum, fetchedAt: new Date(), attempts: 0 } } } } });
        }
        const left = json.fair_usage?.records_remaining;
        if (typeof left === "number" && left < reserve()) stop = `Paused: Blitz has ${left.toLocaleString()} records left this cycle (reserve ${reserve().toLocaleString()} is kept for live lists).${json.fair_usage?.next_reset_at ? ` Resets ${json.fair_usage.next_reset_at}.` : ""}`;
      } else if (status === 402) {
        stop = `Paused: Blitz records for this cycle are used up. ${json?.message || ""}`.trim();
        add("missed");
      } else if (status === 401 || status === 403) {
        stop = "Paused: Blitz rejected the API key (BLITZ_API_KEY).";
        add("missed");
      } else {
        // Failed twice (or a request Blitz won't take, e.g. 400/422): saved as failed for good, no retry later.
        add("failed");
        ops.push({ updateOne: { filter: { linkedinUrl: url }, update: { $set: { "workforce.status": "failed", "workforce.attempts": MAX_ATTEMPTS, "workforce.retryAt": null, "workforce.error": `${status || "network"}: ${json?.message || "error"}`.slice(0, 200), "workforce.fetchedAt": new Date() } } } });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(WF_PARALLEL, todo.length) }, worker));
  if (ops.length) await MC.bulkWrite(ops as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  return { counts, top, used, usage, stop };
}

// Saves a step's counters and the latest Blitz usage; pauses the sweep when the workforce calls hit a stop.
async function record(st: SweepState, used: { search: number; workforce: number }, wf: Awaited<ReturnType<typeof workforceFor>>, usage: Usage, extra: { set?: Record<string, unknown>; inc?: Record<string, number> } = {}) {
  const set: Record<string, unknown> = { lastStepAt: new Date(), waiting: "", error: wf.stop, ...(extra.set || {}) };
  const inc: Record<string, number> = { usedToday: used.search + used.workforce, recordsUsed: used.search + used.workforce, searchRecords: used.search, workforceRecords: used.workforce, ...(extra.inc || {}) };
  for (const [k, v] of Object.entries(wf.counts)) if (v) inc[`counts.${k}`] = (inc[`counts.${k}`] || 0) + v;
  for (const [k, v] of Object.entries(wf.top)) if (/^[A-Z]{2}$/.test(k)) inc[`top.${k}`] = v;
  if (usage?.records_remaining !== undefined) set.recordsRemaining = usage.records_remaining;
  if (usage?.next_reset_at) set.nextResetAt = usage.next_reset_at;
  if (wf.stop) set.status = "paused";
  await (await meta()).updateOne(ours(st), { $set: set, $inc: inc });
}

// ---------- phase A: companies already in the database ----------

type DbRow = { _id: Types.ObjectId; linkedinUrl: string; employeesOnLinkedin?: number | null; hq?: { countryCode?: string } };

// The next batch in (employees desc, _id asc) order, companies without a count last. Each query uses the
// { hq.countryCode, employeesOnLinkedin: -1, _id } index.
async function dbBatch(st: SweepState, limit: number): Promise<DbRow[]> {
  const MC = await masterCompanies();
  const scope = dbScope(st);
  const c = st.dbCursor;
  const run = (q: Record<string, unknown>, n: number) => MC.find({ ...scope, ...q }).sort({ employeesOnLinkedin: -1, _id: 1 }).limit(n).select("linkedinUrl employeesOnLinkedin hq.countryCode").lean<DbRow[]>();
  const out: DbRow[] = [];
  if (!c) out.push(...await run({ employeesOnLinkedin: { $ne: null, ...(st.minEmployees > 1 ? { $gte: st.minEmployees } : {}) } }, limit));
  else if (c.emp !== null) {
    out.push(...await run({ employeesOnLinkedin: c.emp, _id: { $gt: new Types.ObjectId(c.id) } }, limit));
    if (out.length < limit) out.push(...await run({ employeesOnLinkedin: { $lt: c.emp, $ne: null, ...(st.minEmployees > 1 ? { $gte: st.minEmployees } : {}) } }, limit - out.length));
  }
  // Companies without an employee count come last, only when the sweep goes down to 1 employee.
  if (out.length < limit && st.minEmployees <= 1) {
    const after = c && c.emp === null ? { _id: { $gt: new Types.ObjectId(c.id) } } : {};
    out.push(...await MC.find({ ...scope, employeesOnLinkedin: null, ...after }).sort({ _id: 1 }).limit(limit - out.length).select("linkedinUrl employeesOnLinkedin hq.countryCode").lean<DbRow[]>());
  }
  return out;
}

async function dbStep(st: SweepState, room: number): Promise<number> {
  const m = await meta();
  if (st.dbTotal === null) {
    const MC = await masterCompanies();
    const total = await MC.countDocuments(dbScope(st)).maxTimeMS(120_000).catch(() => null);
    if (total !== null) await m.updateOne(ours(st), { $set: { dbTotal: total } });
  }
  const rows = await dbBatch(st, Math.min(DB_BATCH, Math.max(1, room)));
  if (!rows.length) {
    await m.updateOne(ours(st), { $set: { dbDone: true, phase: "search", dbCursor: null, lastStepAt: new Date() } });
    return 0;
  }
  const last = rows[rows.length - 1];
  // The stored URL as-is: the workforce is saved by matching it exactly.
  const items = rows.map((r) => ({ url: r.linkedinUrl, hq: String(r.hq?.countryCode || st.country).toUpperCase() }));
  const wf = await workforceFor(items, st, room);
  // A stop mid-batch keeps the cursor, so the unfinished companies are picked up again on resume.
  const cursor: DbCursor = { emp: typeof last.employeesOnLinkedin === "number" ? last.employeesOnLinkedin : null, id: String(last._id) };
  await record(st, { search: 0, workforce: wf.used }, wf, wf.usage, { set: { phase: "db", ...(wf.stop ? {} : { dbCursor: cursor }) }, inc: wf.stop ? {} : { "counts.dbChecked": rows.length } });
  return 0;
}

// ---------- phase B: Blitz company search by band ----------

type Row = { linkedin_url?: string; hq?: { country_code?: string | null } | null };

async function searchStep(st: SweepState, room: number, band: number): Promise<number> {
  const m = await meta();
  const i = nextSlice(st.slices, band);
  if (i < 0) return 0; // the band just finished; the next step picks the next row
  const cap = searchCap();
  const s = st.slices[i];
  const counting = s.state === "count";
  // Each company can cost 2 records (search + workforce), so a page is sized to fit what's left today.
  const max = counting ? 1 : Math.max(1, Math.min(SEARCH_PAGE, cap - s.fetched, Math.floor(room / 2)));
  const { status, json } = await blitzSearch(sliceFilters(st.country, s), max, counting ? null : s.cursor, SEARCH_PAGE);
  if (status !== 200 || !json) {
    if (status === 402) { await pauseSweep("system", `Paused: Blitz records for this cycle are used up. ${json?.message || ""}`.trim()); return 60_000; }
    if (status === 401 || status === 403) { await pauseSweep("system", "Paused: Blitz rejected the API key (BLITZ_API_KEY)."); return 60_000; }
    if (status === 429) return 2_000;
    if (status === 400 || status === 422) { await pauseSweep("system", `Blitz refused the search on ${sliceLabel(s)} (${status}): ${json?.message || ""}`.trim()); return 60_000; }
    await m.updateOne({ _id: META_ID }, { $set: { error: `${status || "network"}: ${json?.message || "Blitz error"} (retrying)` } });
    return 30_000;
  }

  const rows = (json.results || []) as Row[];
  const before = rows.length;
  const { upserted, skipped, excluded } = await storeCompanies(json.results || [], `workforce_sweep_${st.country}`);
  const searchUsed = typeof json.fair_usage?.records_used === "number" ? json.fair_usage.records_used : before;
  // Companies moved out by Clean data aren't saved, so their workforce isn't fetched either.
  const linked = rows.map((r) => ({ url: canonicalLinkedin(r.linkedin_url || ""), hq: String(r.hq?.country_code || st.country).toUpperCase() })).filter((x) => x.url);
  const items = linked.filter((x) => !excluded.has(x.url));
  const wf = await workforceFor(items, st, Math.max(0, room - searchUsed));

  const set: Record<string, unknown> = { phase: "search" };
  const inc: Record<string, number> = { "counts.companies": before, "counts.inserted": upserted, "counts.updated": Math.max(0, before - upserted - skipped), "counts.noLinkedin": before - linked.length };
  const push: SweepSlice[] = [];
  if (counting) {
    const total = typeof json.total_results === "number" ? json.total_results : before;
    set[`slices.${i}.total`] = total;
    set[`slices.${i}.fetched`] = before;
    if (total <= before) set[`slices.${i}.state`] = "done";
    else if (total < cap) set[`slices.${i}.state`] = "walk";
    else {
      const sp = splitSlice(s);
      if (!sp) { set[`slices.${i}.state`] = "walk"; set[`slices.${i}.capped`] = true; }
      else {
        set[`slices.${i}.state`] = "split";
        set[`slices.${i}.splitBy`] = sp.by;
        set[`slices.${i}.children`] = sp.children.map((_, k) => st.slices.length + k);
        for (const c of sp.children) push.push({ ...c, band: s.band, state: "count", total: null, fetched: 0, cursor: null, parent: i } as SweepSlice);
      }
    }
    // The 1-record count already returned the first company; walking from the start fetches it again (one search
    // record; its workforce is fresh by then, so it isn't fetched twice). Keeps the cursor logic simple.
    if (set[`slices.${i}.state`] === "walk") set[`slices.${i}.fetched`] = 0;
  } else {
    const fetched = s.fetched + before;
    const next = json.cursor || null;
    const done = !next || before === 0 || fetched >= Math.min(cap, s.total ?? cap);
    set[`slices.${i}.fetched`] = fetched;
    set[`slices.${i}.cursor`] = done ? null : next;
    if (done) set[`slices.${i}.state`] = "done";
  }
  if (push.length) await m.updateOne(ours(st), { $push: { slices: { $each: push } } } as Record<string, unknown>);
  await record(st, { search: searchUsed, workforce: wf.used }, wf, wf.usage || json.fair_usage, { set, inc });
  return 0;
}

// ---------- loop ----------

// One batch of work on the first unpaused, unfinished row (step 1: up to 1,000 companies; a band: one search page).
// Exported for tests.
export async function sweepStep(): Promise<number> {
  if (!harvestDbConfigured()) return 60_000;
  const m = await meta();
  const st = await load();
  if (st.status !== "running") return 10_000;
  if (!apiKey()) { await pauseSweep("system", "BLITZ_API_KEY isn't set on the server."); return 60_000; }
  const day = today();
  if (st.day !== day) { await m.updateOne({ _id: META_ID }, { $set: { day, usedToday: 0 } }); st.day = day; st.usedToday = 0; }
  const room = st.dailyCap - st.usedToday;
  if (room <= 0) {
    if (st.waiting !== "daily_cap") await m.updateOne({ _id: META_ID }, { $set: { waiting: "daily_cap" } });
    return 60_000;
  }
  const row = nextRow(st);
  if (!row) {
    const left = rowKeys(st).filter((k) => !rowFinished(st, k));
    if (!left.length) { await m.updateOne({ _id: META_ID }, { $set: { status: "done", finishedAt: new Date(), waiting: "" } }); return 10_000; }
    if (st.waiting !== "all_paused") await m.updateOne({ _id: META_ID }, { $set: { waiting: "all_paused" } });
    return 10_000; // everything left is paused: wait, spending nothing
  }
  return row === "db" ? dbStep(st, room) : searchStep(st, room, Number(row.slice(1)));
}

let started = false;
export function startWorkforceSweepWorker() {
  if (started) return;
  started = true;
  void (async () => {
    for (;;) {
      let wait = 10_000;
      try {
        wait = await sweepStep();
      } catch (e) {
        console.error("[workforce-sweep]", e instanceof Error ? e.message : e);
        await meta().then((m) => m.updateOne({ _id: META_ID }, { $set: { error: e instanceof Error ? e.message.slice(0, 300) : String(e) } })).catch(() => undefined);
        wait = 30_000;
      }
      await sleep(wait);
    }
  })();
}
