import { connectHarvestDB, harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { blitzSearch, canonicalLinkedin, storeCompanies } from "@/lib/enterprise/blitz-harvest";
import { COUNTRY_CAP, MAX_EMPLOYEES, sliceFilters, sliceLabel, splitSlice, type CountrySlice } from "@/lib/enterprise/country-harvest";
import { fetchDistribution, summarise, type DistributionResponse } from "@/lib/enterprise/workforce-finder";

// Workforce sweep: every company Blitz has with its HQ in one country (default US), biggest first, in employee
// bands: 501+, 401-500, 301-400, 201-300, 101-200, then 10 at a time (91-100 ... 11-20), then 1-10. A band is
// finished (searched to the end and every company's workforce fetched) before the next one starts.
// For each page of Blitz search results (POST /v2/search/companies, 1 record per result):
//   1. the companies are saved to master_companies (storeCompanies: upsert by LinkedIn URL, so an existing
//      company is updated and a new one inserted),
//   2. each company's workforce is fetched from Blitz Company Distribution by Country (1 record when found, 0 when
//      Blitz doesn't know it) and saved as `workforce`, the same shape as the workforce finder. At most 2 attempts
//      per company, back to back; then it's saved as not_found or failed for good (no later retry) and the sweep
//      moves on. A company whose workforce was fetched within `refreshDays` is skipped (0 = always refetch).
// A band over Blitz's 50,000-per-search cap is split like a country harvest (employee count, industry groups,
// founded year). Bounded like the other Blitz workers: a daily record limit (both calls count), the harvest reserve
// (BLITZ_HARVEST_RESERVE: stops when Blitz reports fewer records left) and a full stop on 402 or a rejected key.
// State lives in harvest_meta (_id "workforce_sweep"). WORKFORCE_SWEEP=off on the server switches the worker off.

const META = "harvest_meta";
const META_ID = "workforce_sweep";
const PAGE = 50;
const MAX_ATTEMPTS = 2; // workforce attempts per company
const REFRESH_DEFAULT = 30;
export const SWEEP_DAILY_CAP = 1_000_000;
const MAX_DAILY_CAP = 2_000_000;

const apiKey = () => (process.env.BLITZ_API_KEY || "").trim();
const searchGap = () => 1000 / Math.max(0.2, Math.min(25, Number(process.env.BLITZ_HARVEST_RPS) || 4));
const workforceGap = () => 1000 / Math.max(0.2, Math.min(20, Number(process.env.BLITZ_WORKFORCE_RPS) || 3));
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
type Counts = {
  companies?: number; inserted?: number; updated?: number; noLinkedin?: number;
  found?: number; notFound?: number; failed?: number; skippedFresh?: number; missed?: number; mismatch?: number;
};
export type SweepState = {
  status: "idle" | "running" | "paused" | "done";
  waiting: "" | "daily_cap";
  country: string; minEmployees: number; refreshDays: number; dailyCap: number;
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
  status: "idle", waiting: "", country: "US", minEmployees: 1, refreshDays: REFRESH_DEFAULT, dailyCap: SWEEP_DAILY_CAP, bands: [], slices: [],
  day: "", usedToday: 0, recordsUsed: 0, searchRecords: 0, workforceRecords: 0, counts: {}, top: {},
  recordsRemaining: null, nextResetAt: "", startedAt: null, finishedAt: null, lastStepAt: null, updatedBy: "", error: "",
};

async function meta() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db.collection<SweepState & { _id: string }>(META);
}
async function load(): Promise<SweepState> {
  const doc = await (await meta()).findOne({ _id: META_ID });
  const { _id, ...rest } = { ...EMPTY, ...(doc || {}), _id: META_ID };
  void _id;
  return rest as SweepState;
}

const cleanCountry = (v: unknown) => (/^[A-Za-z]{2}$/.test(String(v || "").trim()) ? String(v).trim().toUpperCase() : "US");
const clampCap = (v: unknown) => Math.max(1, Math.min(MAX_DAILY_CAP, Math.round(Number(v) || SWEEP_DAILY_CAP)));
const clampMin = (v: unknown) => Math.max(1, Math.min(MAX_EMPLOYEES, Math.round(Number(v) || 1)));
const clampRefresh = (v: unknown) => (v === "" || v === undefined || v === null ? REFRESH_DEFAULT : Math.max(0, Math.min(3650, Math.round(Number(v) || 0))));

// The next slice: the lowest unfinished band; within it, count before walking, oldest first.
function nextSlice(slices: SweepSlice[]): number {
  let best = -1;
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    if (s.state !== "count" && s.state !== "walk") continue;
    if (best < 0) { best = i; continue; }
    const b = slices[best];
    if (s.band < b.band || (s.band === b.band && s.state === "count" && b.state === "walk")) best = i;
  }
  return best;
}

// ---------- status / control ----------

export async function sweepStatus() {
  const st = await load();
  if (st.day !== today()) st.usedToday = 0;
  const bands = st.bands.map((b, i) => {
    const mine = st.slices.filter((s) => s.band === i);
    const root = st.slices[i];
    const fetched = mine.filter((s) => s.state !== "split").reduce((sum, s) => sum + (s.fetched || 0), 0);
    const finished = mine.length > 0 && mine.every((s) => s.state === "done" || s.state === "split");
    const capped = mine.filter((s) => s.capped).reduce((sum, s) => sum + Math.max(0, (s.total || 0) - COUNTRY_CAP), 0);
    return { label: bandLabel(b), total: root?.total ?? null, fetched, finished, started: mine.some((s) => s.total !== null), unreachable: capped };
  });
  const i = nextSlice(st.slices);
  const { slices, ...rest } = st;
  void slices;
  return {
    enabled: workforceSweepEnabled(), keySet: !!apiKey(), reserve: reserve(),
    state: { ...rest, current: i >= 0 ? sliceLabel(st.slices[i]) : "" },
    bands,
  };
}

type Opts = { country?: unknown; minEmployees?: unknown; refreshDays?: unknown; dailyCap?: unknown };

// Start or resume. A new country or lowest band (or a finished sweep) starts over from the top band.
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

// ---------- one step: one Blitz search page, then the workforce of each company on it ----------

type Row = { linkedin_url?: string; hq?: { country_code?: string | null } | null };
type Usage = DistributionResponse["fair_usage"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function workforceFor(rows: Row[], st: SweepState, room: number) {
  const MC = await masterCompanies();
  const urls = Array.from(new Set(rows.map((r) => canonicalLinkedin(r.linkedin_url || "")).filter(Boolean)));
  const known = new Map(
    (await MC.find({ linkedinUrl: { $in: urls } }).select("linkedinUrl workforce.fetchedAt workforce.status").lean<Array<{ linkedinUrl: string; workforce?: { fetchedAt?: Date; status?: string } }>>())
      .map((d) => [d.linkedinUrl, d.workforce]),
  );
  const counts: Counts = { noLinkedin: rows.length - rows.filter((r) => canonicalLinkedin(r.linkedin_url || "")).length };
  const top: Record<string, number> = {};
  const ops: Array<Record<string, unknown>> = [];
  const freshAfter = st.refreshDays > 0 ? Date.now() - st.refreshDays * 86400_000 : Infinity;
  let used = 0;
  let usage: Usage;
  let stop = "";
  const hqOf = new Map(rows.map((r) => [canonicalLinkedin(r.linkedin_url || ""), String(r.hq?.country_code || st.country).toUpperCase()]));
  for (let k = 0; k < urls.length; k++) {
    const url = urls[k];
    const w = known.get(url);
    if (w?.fetchedAt && new Date(w.fetchedAt).getTime() > freshAfter && (w.status === "found" || w.status === "not_found")) { counts.skippedFresh = (counts.skippedFresh || 0) + 1; continue; }
    if (used >= room || stop) { counts.missed = (counts.missed || 0) + 1; continue; }
    const t0 = Date.now();
    // Up to 2 attempts: a second one only for "not found", rate limiting (429) or a temporary error (5xx/network).
    let status = 0;
    let json: DistributionResponse | null = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      ({ status, json } = await fetchDistribution(url));
      if (json?.fair_usage) usage = json.fair_usage;
      const again = attempt < MAX_ATTEMPTS && (status === 429 || status === 0 || status >= 500 || (status === 200 && json?.found === false));
      if (!again) break;
      await sleep(status === 429 ? 5_000 : 1_000);
    }
    if (status === 200 && json) {
      if (json.found === false) {
        counts.notFound = (counts.notFound || 0) + 1;
        ops.push({ updateOne: { filter: { linkedinUrl: url }, update: { $set: { workforce: { status: "not_found", fetchedAt: new Date(), attempts: MAX_ATTEMPTS } } } } });
      } else {
        const sum = summarise(json, hqOf.get(url) || st.country);
        used += typeof json.fair_usage?.records_used === "number" ? json.fair_usage.records_used : 1;
        counts.found = (counts.found || 0) + 1;
        if (sum.hqMismatch) counts.mismatch = (counts.mismatch || 0) + 1;
        if (sum.topCountry) top[sum.topCountry] = (top[sum.topCountry] || 0) + 1;
        ops.push({ updateOne: { filter: { linkedinUrl: url }, update: { $set: { workforce: { ...sum, fetchedAt: new Date(), attempts: 0 } } } } });
      }
      const left = json.fair_usage?.records_remaining;
      if (typeof left === "number" && left < reserve()) stop = `Paused: Blitz has ${left.toLocaleString()} records left this cycle (reserve ${reserve().toLocaleString()} is kept for live lists).${json.fair_usage?.next_reset_at ? ` Resets ${json.fair_usage.next_reset_at}.` : ""}`;
    } else if (status === 402) {
      stop = `Paused: Blitz records for this cycle are used up. ${json?.message || ""}`.trim();
    } else if (status === 401 || status === 403) {
      stop = "Paused: Blitz rejected the API key (BLITZ_API_KEY).";
    } else {
      // Failed twice (or a request Blitz won't take, e.g. 400/422): saved as failed for good, no retry later.
      counts.failed = (counts.failed || 0) + 1;
      ops.push({ updateOne: { filter: { linkedinUrl: url }, update: { $set: { "workforce.status": "failed", "workforce.attempts": MAX_ATTEMPTS, "workforce.retryAt": null, "workforce.error": `${status || "network"}: ${json?.message || "error"}`.slice(0, 200), "workforce.fetchedAt": new Date() } } } });
    }
    const spent = Date.now() - t0;
    if (spent < workforceGap()) await sleep(workforceGap() - spent);
  }
  if (ops.length) await MC.bulkWrite(ops as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  return { counts, top, used, usage, stop };
}

// One page of work; exported for tests. The worker loop below calls it.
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
  const i = nextSlice(st.slices);
  if (i < 0) {
    await m.updateOne({ _id: META_ID }, { $set: { status: "done", finishedAt: new Date(), waiting: "" } });
    return 10_000;
  }
  const s = st.slices[i];
  const counting = s.state === "count";
  // Each company can cost 2 records (search + workforce), so a page is sized to fit what's left today.
  const max = counting ? 1 : Math.max(1, Math.min(PAGE, COUNTRY_CAP - s.fetched, Math.floor(room / 2)));
  const t0 = Date.now();
  const { status, json } = await blitzSearch(sliceFilters(st.country, s), max, counting ? null : s.cursor);
  if (status !== 200 || !json) {
    if (status === 402) { await pauseSweep("system", `Paused: Blitz records for this cycle are used up. ${json?.message || ""}`.trim()); return 60_000; }
    if (status === 401 || status === 403) { await pauseSweep("system", "Paused: Blitz rejected the API key (BLITZ_API_KEY)."); return 60_000; }
    if (status === 429) return 10_000;
    if (status === 400 || status === 422) { await pauseSweep("system", `Blitz refused the search on ${sliceLabel(s)} (${status}): ${json?.message || ""}`.trim()); return 60_000; }
    await m.updateOne({ _id: META_ID }, { $set: { error: `${status || "network"}: ${json?.message || "Blitz error"} (retrying)` } });
    return 30_000;
  }

  const rows = (json.results || []) as Row[];
  const before = rows.length;
  const { upserted, skipped } = await storeCompanies(json.results || [], `workforce_sweep_${st.country}`);
  const searchUsed = typeof json.fair_usage?.records_used === "number" ? json.fair_usage.records_used : before;
  const wf = await workforceFor(rows, st, Math.max(0, room - searchUsed));
  const usage = wf.usage || json.fair_usage;

  const set: Record<string, unknown> = { lastStepAt: new Date(), waiting: "", error: wf.stop };
  const inc: Record<string, number> = {
    usedToday: searchUsed + wf.used, recordsUsed: searchUsed + wf.used, searchRecords: searchUsed, workforceRecords: wf.used,
    "counts.companies": before, "counts.inserted": upserted, "counts.updated": Math.max(0, before - upserted - skipped),
  };
  for (const [k, v] of Object.entries(wf.counts)) if (v) inc[`counts.${k}`] = v;
  for (const [k, v] of Object.entries(wf.top)) if (/^[A-Z]{2}$/.test(k)) inc[`top.${k}`] = v;
  if (usage?.records_remaining !== undefined) set.recordsRemaining = usage.records_remaining;
  if (usage?.next_reset_at) set.nextResetAt = usage.next_reset_at;
  if (wf.stop) set.status = "paused";

  const push: SweepSlice[] = [];
  if (counting) {
    const total = typeof json.total_results === "number" ? json.total_results : before;
    set[`slices.${i}.total`] = total;
    set[`slices.${i}.fetched`] = before;
    if (total <= before) set[`slices.${i}.state`] = "done";
    else if (total < COUNTRY_CAP) set[`slices.${i}.state`] = "walk";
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
    // The 1-record count already returned the first company; walking from the start fetches it again (cheap and
    // harmless: same upsert), which keeps the cursor logic simple.
    if (set[`slices.${i}.state`] === "walk") set[`slices.${i}.fetched`] = 0;
  } else {
    const fetched = s.fetched + before;
    const next = json.cursor || null;
    const done = !next || before === 0 || fetched >= Math.min(COUNTRY_CAP, s.total ?? COUNTRY_CAP);
    set[`slices.${i}.fetched`] = fetched;
    set[`slices.${i}.cursor`] = done ? null : next;
    if (done) set[`slices.${i}.state`] = "done";
  }
  if (push.length) await m.updateOne({ _id: META_ID }, { $push: { slices: { $each: push } } } as Record<string, unknown>);
  await m.updateOne({ _id: META_ID }, { $set: set, $inc: inc });
  const spent = Date.now() - t0;
  return Math.max(0, searchGap() - spent);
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
