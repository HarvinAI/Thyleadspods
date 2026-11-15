import { connectHarvestDB, harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { scanTechDetailed, type TechScanOutcome } from "@/lib/techscan";
import { buildTechScansActive } from "@/lib/enterprise/build-runner";
import { detectThreadsAvailable } from "@/lib/techscan/detect-pool";

// Tech finder: scans the homepage of every master company (harvest DB) with the same detector Data Building uses
// and saves the result on the company as `tech` { status, items[{name, category}], scannedAt, attempts, retryAt, error }.
// One background loop in the worker process, started/paused from the Data Harvest page. Control and running
// totals live in harvest_meta (_id "tech_finder"). Companies harvested later are picked up automatically while
// it's running. Temporary failures are retried up to MAX_ATTEMPTS times, RETRY_MS apart.
// Load: CONCURRENCY homepage requests at once (default 5, max 20); pattern matching (~1 s CPU per site, up to
// 2+ s on big pages) runs in TECH_FINDER_THREADS worker threads (default 2, see techscan/detect-pool.ts), so the
// main process stays responsive. It waits while a Data Building list is scanning technologies, so live lists
// come first. TECH_FINDER=off on the server switches it off entirely.

const META = "harvest_meta";
const META_ID = "tech_finder";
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
};
const EMPTY: TechFinderState = { status: "idle", concurrency: DEFAULT_CONCURRENCY, waiting: false, scanned: 0, counts: {}, startedAt: null, lastBatchAt: null, updatedBy: "", error: "" };

export const techFinderEnabled = () => (process.env.TECH_FINDER || "on").toLowerCase() !== "off";
const clampConcurrency = (v: unknown) => Math.max(1, Math.min(MAX_CONCURRENCY, Math.round(Number(v) || DEFAULT_CONCURRENCY)));

async function meta() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db.collection<TechFinderState & { _id: string }>(META);
}

const PENDING = { "tech.status": null, domain: { $gt: "" } };
const retryDue = (now: Date) => ({ "tech.status": "failed", "tech.retryAt": { $lte: now } });

// The "remaining" count walks the queue index; cached so the page's polling doesn't repeat it every time.
let remainingCache: { at: number; value: number } | null = null;
async function remaining(): Promise<number | null> {
  if (remainingCache && Date.now() - remainingCache.at < 120_000) return remainingCache.value;
  const MC = await masterCompanies();
  const value = await MC.countDocuments(PENDING).maxTimeMS(30_000).catch(() => null);
  if (value !== null) remainingCache = { at: Date.now(), value };
  return value ?? remainingCache?.value ?? null;
}

export async function techFinderStatus() {
  const MC = await masterCompanies();
  const [doc, total, left] = await Promise.all([(await meta()).findOne({ _id: META_ID }), MC.estimatedDocumentCount(), remaining()]);
  const { _id, ...rest } = { ...EMPTY, ...(doc || {}), _id: META_ID };
  void _id;
  return { enabled: techFinderEnabled(), state: rest, total, remaining: left };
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
  type Row = { _id: unknown; domain: string; tech?: { attempts?: number } };
  let batch = await MC.find(PENDING).select("domain tech.attempts").limit(BATCH).lean<Row[]>();
  const fromQueue = batch.length > 0;
  if (!fromQueue) batch = await MC.find(retryDue(now)).select("domain tech.attempts").limit(BATCH).lean<Row[]>();
  if (batch.length === 0) {
    if (!st.waiting) await m.updateOne({ _id: META_ID }, { $set: { waiting: true, lastBatchAt: now } });
    return 120_000;
  }

  const counts: Partial<Record<Outcome, number>> = {};
  const ops: Array<Record<string, unknown>> = [];
  await pool(batch, clampConcurrency(st.concurrency), async (c) => {
    const r = await scanOne(c.domain);
    const attempts = (c.tech?.attempts || 0) + 1;
    const retry = r.status === "failed" && attempts < MAX_ATTEMPTS;
    counts[r.status] = (counts[r.status] || 0) + 1;
    ops.push({
      updateOne: {
        filter: { _id: c._id },
        update: { $set: { tech: { status: r.status, items: r.items, scannedAt: new Date(), attempts, retryAt: retry ? new Date(Date.now() + RETRY_MS) : null, error: r.error || "" } } },
      },
    });
  });
  await MC.bulkWrite(ops as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  const inc: Record<string, number> = { scanned: batch.length };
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
