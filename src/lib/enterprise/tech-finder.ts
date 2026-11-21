import { connectHarvestDB, harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { scanTechDetailed, type TechScanOutcome } from "@/lib/techscan";
import { buildTechScansActive } from "@/lib/enterprise/build-runner";
import { detectThreadsAvailable, type SiteText } from "@/lib/techscan/detect-pool";
import { KW_VERSION, candidatesFor, finalKeywords, type Candidate } from "@/lib/enterprise/keywords";

// Tech finder: scans the homepage of every master company (harvest DB) with the same detector Data Building uses
// and saves the result on the company as `tech` { status, items[{name, category}], scannedAt, attempts, retryAt, error }.
// One background loop in the worker process, started/paused from the Data Harvest page. Control and running
// totals live in harvest_meta (_id "tech_finder"). Companies harvested later are picked up automatically while
// it's running. Temporary failures are retried up to MAX_ATTEMPTS times, RETRY_MS apart.
// Load: CONCURRENCY homepage requests at once (default 5, max 20); pattern matching (~1 s CPU per site, up to
// 2+ s on big pages) runs in TECH_FINDER_THREADS worker threads (default 2, see techscan/detect-pool.ts), so the
// main process stays responsive. It waits while a Data Building list is scanning technologies, so live lists
// come first. TECH_FINDER=off on the server switches it off entirely.
// Keywords: the same page download also yields the site's self-description (`site`, techscan/site-text.js),
// which becomes rule-based `keywords` (lib/enterprise/keywords.ts) together with Blitz specialties/about.
// keyword_df counts in how many companies each phrase appears (each company counted once), which down-weights
// phrases everyone uses. Rebuild keywords recomputes every company's list from its stored candidates with the
// latest counts (no network), worth running after the corpus has grown a lot.

const META = "harvest_meta";
const META_ID = "tech_finder";
const DF = "keyword_df";
// 2: adds parent-company signals (final host, canonical, copyright, parentOrganization) for corp-links.ts.
export const SITE_V = 2;
const REBUILD_BATCH = 500;
const BATCH = 100;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 6 * 3600_000;
const SCAN_HARD_MS = 20_000;
export const DEFAULT_CONCURRENCY = 5;
export const MAX_CONCURRENCY = 20;

type Outcome = TechScanOutcome["status"];
export type TechFinderState = {
  status: "idle" | "running" | "paused";
  concurrency: number;
  waiting: boolean; // running, but every company with a domain is already scanned
  scanned: number;
  counts: Partial<Record<Outcome, number>>;
  startedAt: Date | null;
  lastBatchAt: Date | null;
  updatedBy: string;
  error: string;
  kwDocs: number; // companies counted into keyword_df (the corpus size for IDF)
  reread?: number; // readable sites read again for newer site fields (SITE_V)
  keywords: number; // companies that got a keyword list
  rebuild: { status: "idle" | "running" | "done"; lastId: unknown; done: number; startedAt: Date | null; finishedAt: Date | null; startedBy: string } | null;
};
const EMPTY: TechFinderState = { status: "idle", concurrency: DEFAULT_CONCURRENCY, waiting: false, scanned: 0, counts: {}, startedAt: null, lastBatchAt: null, updatedBy: "", error: "", kwDocs: 0, keywords: 0, rebuild: null };

export const techFinderEnabled = () => (process.env.TECH_FINDER || "on").toLowerCase() !== "off";
const clampConcurrency = (v: unknown) => Math.max(1, Math.min(MAX_CONCURRENCY, Math.round(Number(v) || DEFAULT_CONCURRENCY)));

async function meta() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db.collection<TechFinderState & { _id: string }>(META);
}

const PENDING = { "tech.status": null, domain: { $gt: "" } };
// Scanned before keywords existed: scanned once more so they get site text and keywords.
const BACKFILL = { "tech.status": { $in: ["found", "none", "blocked", "dead"] }, "keywords.builtAt": null };
const retryDue = (now: Date) => ({ "tech.status": "failed", "tech.retryAt": { $lte: now } });
// Readable sites stored with an older site-text version: read once more for the newer fields (lowest priority).
// Their keywords are kept; a temporary failure leaves the stored tech/site untouched.
export const RESCAN = { "tech.status": { $in: ["found", "none"] }, "site.v": { $lt: SITE_V } };

// The "remaining" count walks the queue index (or the whole collection while that index is still building), so
// it never holds up the status call: it runs in the background and the page shows the last value (or "—").
let remainingCache: { at: number; value: number } | null = null;
let counting: Promise<void> | null = null;
function remaining(): number | null {
  if ((!remainingCache || Date.now() - remainingCache.at > 120_000) && !counting) {
    counting = (async () => {
      const MC = await masterCompanies();
      const value = await MC.countDocuments(PENDING).maxTimeMS(60_000).catch(() => null);
      if (value !== null) remainingCache = { at: Date.now(), value };
    })().catch(() => undefined).finally(() => { counting = null; });
  }
  return remainingCache?.value ?? null;
}

export async function techFinderStatus() {
  const MC = await masterCompanies();
  const [doc, total] = await Promise.all([(await meta()).findOne({ _id: META_ID }), MC.estimatedDocumentCount()]);
  const left = remaining();
  const { _id, ...rest } = { ...EMPTY, ...(doc || {}), _id: META_ID };
  void _id;
  const rebuild = rest.rebuild ? { ...rest.rebuild, lastId: undefined } : null;
  return { enabled: techFinderEnabled(), state: { ...rest, rebuild }, total, remaining: left };
}

export async function startTechFinder(actor: string, concurrency?: unknown) {
  const now = new Date();
  await (await meta()).updateOne({ _id: META_ID }, [
    { $set: { status: "running", waiting: false, error: "", updatedBy: actor, concurrency: clampConcurrency(concurrency ?? DEFAULT_CONCURRENCY), startedAt: { $ifNull: ["$startedAt", now] }, scanned: { $ifNull: ["$scanned", 0] }, counts: { $ifNull: ["$counts", {}] } } },
  ], { upsert: true });
}

export async function pauseTechFinder(actor: string) {
  await (await meta()).updateOne({ _id: META_ID }, { $set: { status: "paused", waiting: false, updatedBy: actor } });
}

export async function setTechFinderConcurrency(actor: string, concurrency: unknown) {
  const c = clampConcurrency(concurrency);
  await (await meta()).updateOne({ _id: META_ID }, { $set: { concurrency: c, updatedBy: actor }, $setOnInsert: { status: "idle" } }, { upsert: true });
  return c;
}

export async function startKeywordRebuild(actor: string): Promise<{ ok: boolean; error?: string }> {
  const m = await meta();
  const st = await m.findOne({ _id: META_ID });
  if (st?.rebuild?.status === "running") return { ok: false, error: "A keyword rebuild is already running." };
  if (!st?.kwDocs) return { ok: false, error: "No company has keywords yet. Start the finder first." };
  await m.updateOne({ _id: META_ID }, { $set: { rebuild: { status: "running", lastId: null, done: 0, startedAt: new Date(), finishedAt: null, startedBy: actor } } });
  return { ok: true };
}

async function dfColl() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db.collection<{ _id: string; df: number }>(DF);
}

async function dfFor(phrases: Iterable<string>): Promise<Map<string, number>> {
  const ids = Array.from(new Set(phrases));
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const coll = await dfColl();
  for (let i = 0; i < ids.length; i += 5000) {
    for (const d of await coll.find({ _id: { $in: ids.slice(i, i + 5000) } }).toArray()) out.set(d._id, d.df);
  }
  return out;
}

// Recomputes keyword lists from stored candidates with the current phrase counts, REBUILD_BATCH companies a step.
async function rebuildStep(st: TechFinderState): Promise<number> {
  const m = await meta();
  const MC = await masterCompanies();
  const rb = st.rebuild!;
  type Row = { _id: unknown; keywords?: { candidates?: Candidate[] } };
  const q: Record<string, unknown> = { "keywords.candidates.0": { $exists: true } };
  if (rb.lastId) q._id = { $gt: rb.lastId };
  const rows = await MC.find(q).sort({ _id: 1 }).limit(REBUILD_BATCH).select("keywords.candidates").lean<Row[]>();
  if (rows.length === 0) {
    await m.updateOne({ _id: META_ID }, { $set: { "rebuild.status": "done", "rebuild.finishedAt": new Date() } });
    return 1_000;
  }
  const df = await dfFor(rows.flatMap((r) => (r.keywords?.candidates || []).map((c) => c.p)));
  const now = new Date();
  await MC.bulkWrite(rows.map((r) => ({
    updateOne: { filter: { _id: r._id }, update: { $set: { "keywords.list": finalKeywords(r.keywords?.candidates || [], df, st.kwDocs || 0), "keywords.v": KW_VERSION, "keywords.builtAt": now } } },
  })) as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  await m.updateOne({ _id: META_ID }, { $set: { "rebuild.lastId": rows[rows.length - 1]._id }, $inc: { "rebuild.done": rows.length } });
  return 100;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function scanOne(domain: string): Promise<TechScanOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      scanTechDetailed(domain).catch((e) => ({ status: "failed" as const, items: [], error: e instanceof Error ? e.message.slice(0, 120) : "error" })),
      new Promise<TechScanOutcome>((res) => { timer = setTimeout(() => res({ status: "failed", items: [], error: "timeout" }), SCAN_HARD_MS); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function pool<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

// One batch. Returns how long to wait before the next one.
async function tick(): Promise<number> {
  if (!harvestDbConfigured()) return 60_000;
  const m = await meta();
  const st = await m.findOne({ _id: META_ID });
  if (st?.rebuild?.status === "running") return rebuildStep(st);
  if (st?.status !== "running") return 10_000;
  // Never fall back to detecting on the main thread: it would stall every request and job in this process.
  if (!detectThreadsAvailable()) {
    const msg = "The detector thread file (src/lib/techscan/detect-thread.js) isn't on the server, so the tech finder can't run safely.";
    if (st.error !== msg) await m.updateOne({ _id: META_ID }, { $set: { error: msg } });
    return 60_000;
  }
  if (buildTechScansActive() > 0) return 3_000;

  const MC = await masterCompanies();
  const now = new Date();
  type Row = { _id: unknown; domain: string; name?: string; about?: string; specialties?: string[]; industry?: string; tech?: { attempts?: number }; keywords?: { dfCounted?: boolean; builtAt?: Date } };
  const fields = "domain name about specialties industry tech.attempts keywords.dfCounted keywords.builtAt";
  let batch = await MC.find(PENDING).select(fields).limit(BATCH).lean<Row[]>();
  const fromQueue = batch.length > 0;
  if (!fromQueue) batch = await MC.find(retryDue(now)).select(fields).limit(BATCH).lean<Row[]>();
  if (batch.length === 0) batch = await MC.find(BACKFILL).select(fields).limit(BATCH).lean<Row[]>();
  let rescan = false;
  if (batch.length === 0) { batch = await MC.find(RESCAN).select(fields).limit(BATCH).lean<Row[]>(); rescan = batch.length > 0; }
  if (batch.length === 0) {
    if (!st.waiting) await m.updateOne({ _id: META_ID }, { $set: { waiting: true, lastBatchAt: now } });
    return 120_000;
  }

  const counts: Partial<Record<Outcome, number>> = {};
  type Done = { c: Row; set: Record<string, unknown>; kw: { candidates: Candidate[]; sources: string[] } | null };
  const done: Done[] = [];
  let reread = 0;
  await pool(batch, clampConcurrency(st.concurrency), async (c) => {
    const r = await scanOne(c.domain);
    if (rescan) {
      // Re-read for newer site fields only: refresh tech/site when the page loaded, otherwise keep what's stored.
      reread += 1;
      const ok = (r.status === "found" || r.status === "none") && r.site;
      done.push({ c, set: ok ? { tech: { status: r.status, items: r.items, scannedAt: new Date(), attempts: 1, retryAt: null, error: "" }, site: { ...r.site, v: SITE_V, fetchedAt: new Date() } } : { "site.v": SITE_V }, kw: null });
      return;
    }
    const attempts = (c.tech?.attempts || 0) + 1;
    const retry = r.status === "failed" && attempts < MAX_ATTEMPTS;
    counts[r.status] = (counts[r.status] || 0) + 1;
    const set: Record<string, unknown> = { tech: { status: r.status, items: r.items, scannedAt: new Date(), attempts, retryAt: retry ? new Date(Date.now() + RETRY_MS) : null, error: r.error || "" } };
    if (r.site) set.site = { ...r.site, v: SITE_V, fetchedAt: new Date() };
    // A failure that will be retried waits for its retry; everything else gets keywords now (blocked and dead
    // sites from the Blitz specialties/about alone).
    const site: SiteText | null = r.site && !r.site.parked ? r.site : null;
    done.push({ c, set, kw: retry ? null : candidatesFor(site, { name: c.name, domain: c.domain, about: c.about, specialties: c.specialties, industry: c.industry }) });
  });

  // Count each company's phrases into keyword_df once, then score every list against the updated counts.
  const fresh = done.filter((d) => d.kw && !d.c.keywords?.dfCounted);
  const inc1 = new Map<string, number>();
  for (const d of fresh) for (const c of d.kw!.candidates) inc1.set(c.p, (inc1.get(c.p) || 0) + 1);
  if (inc1.size) await (await dfColl()).bulkWrite(Array.from(inc1, ([p, n]) => ({ updateOne: { filter: { _id: p }, update: { $inc: { df: n } }, upsert: true } })), { ordered: false });
  const corpus = (st.kwDocs || 0) + fresh.length;
  const df = await dfFor(done.flatMap((d) => (d.kw?.candidates || []).map((c) => c.p)));
  let built = 0;
  for (const d of done) {
    if (!d.kw) continue;
    const list = finalKeywords(d.kw.candidates, df, corpus);
    if (list.length) built += 1;
    d.set.keywords = { list, candidates: d.kw.candidates, sources: d.kw.sources, dfCounted: true, v: KW_VERSION, builtAt: new Date() };
  }
  await MC.bulkWrite(done.map((d) => ({ updateOne: { filter: { _id: d.c._id }, update: { $set: d.set } } })) as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  const inc: Record<string, number> = rescan ? { reread } : { scanned: batch.length, kwDocs: fresh.length, keywords: built };
  for (const [k, v] of Object.entries(counts)) inc[`counts.${k}`] = v || 0;
  await m.updateOne({ _id: META_ID }, { $inc: inc, $set: { waiting: false, lastBatchAt: new Date(), error: "" } });
  if (fromQueue && remainingCache) remainingCache.value = Math.max(0, remainingCache.value - batch.length);
  return 250;
}

let started = false;
export function startTechFinderWorker() {
  if (started) return;
  started = true;
  void (async () => {
    for (;;) {
      let wait = 10_000;
      try {
        wait = await tick();
      } catch (e) {
        console.error("[tech-finder]", e instanceof Error ? e.message : e);
        await meta().then((m) => m.updateOne({ _id: META_ID }, { $set: { error: e instanceof Error ? e.message.slice(0, 300) : String(e) } })).catch(() => undefined);
        wait = 30_000;
      }
      await sleep(wait);
    }
  })();
}
