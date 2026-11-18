import { Worker } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";

// A small pool of worker threads running detect.js (detect-thread.js), so technology detection never blocks the
// main event loop. The thread file ships in the standalone build via outputFileTracingIncludes
// ("./src/lib/techscan/**/*" in next.config.ts) and is found relative to the working directory.
// TECH_FINDER_THREADS sets the pool size (default 2). A detection that runs longer than DETECT_MS (a pathological
// page) has its thread terminated and replaced.

type Input = { html: string; headers: Record<string, string>; scriptSrcs: string[]; metaMap: Record<string, string>; cookies: string; jsGlobals: Record<string, boolean>; networkUrls: string[] };
export type SiteText = {
  title: string; description: string; ogTitle: string; ogDescription: string; siteName: string; metaKeywords: string[]; lang: string;
  h1: string[]; h2: string[]; h3: string[]; nav: string[]; ldDescription: string; ldNames: string[]; ldTypes: string[]; ldTopics: string[]; parked: boolean;
  // Parent-company signals (corp-links.ts). finalHost is set by scanTechDetailed (where the redirects ended).
  ldOrgName?: string; ldParents?: Array<{ name: string; url: string }>; ldSubOrgs?: Array<{ name: string; url: string }>;
  canonicalHost?: string; ogUrlHost?: string; refreshHost?: string; copyright?: string; finalHost?: string;
};
type Out = { techs: Array<{ name?: string; category?: string }>; site: SiteText | null };
type Job = { id: number; input: Input; html?: string; resolve: (v: Out) => void; reject: (e: Error) => void };
type Slot = { w: Worker; job: Job | null; timer: ReturnType<typeof setTimeout> | null };

const DETECT_MS = 15_000;
const threadFile = () => path.join(process.cwd(), "src", "lib", "techscan", "detect-thread.js");
export const detectThreadsAvailable = () => fs.existsSync(threadFile());
const size = () => Math.max(1, Math.min(8, Math.round(Number(process.env.TECH_FINDER_THREADS) || 2)));

type Pool = { slots: Slot[]; queue: Job[]; seq: number };
const g = global as unknown as { techDetectPool?: Pool };

function finish(pool: Pool, slot: Slot, fn: (j: Job) => void) {
  const job = slot.job;
  if (slot.timer) clearTimeout(slot.timer);
  slot.job = null; slot.timer = null;
  if (job) fn(job);
  next(pool);
}

function spawn(pool: Pool): Slot {
  const slot: Slot = { w: new Worker(threadFile()), job: null, timer: null };
  slot.w.unref();
  slot.w.on("message", (m: { id: number; out?: Out; error?: string }) => {
    if (!slot.job || slot.job.id !== m.id) return;
    finish(pool, slot, (j) => (m.error ? j.reject(new Error(m.error)) : j.resolve(m.out || { techs: [], site: null })));
  });
  const replace = (why: string) => {
    const i = pool.slots.indexOf(slot);
    if (i < 0) return;
    pool.slots.splice(i, 1);
    void slot.w.terminate().catch(() => undefined);
    finish(pool, slot, (j) => j.reject(new Error(why)));
    try { pool.slots.push(spawn(pool)); } catch { /* retried on the next run() */ }
    next(pool);
  };
  slot.w.on("error", (e) => replace(`detector thread crashed: ${e.message}`));
  slot.w.on("exit", () => replace("detector thread exited"));
  (slot as Slot & { replace?: typeof replace }).replace = replace;
  return slot;
}

function next(pool: Pool) {
  for (const slot of pool.slots) {
    if (slot.job || pool.queue.length === 0) continue;
    const job = pool.queue.shift()!;
    slot.job = job;
    slot.timer = setTimeout(() => (slot as Slot & { replace?: (why: string) => void }).replace?.("detection took too long"), DETECT_MS);
    slot.w.postMessage({ id: job.id, input: job.input, html: job.html });
  }
}

function pool(): Pool {
  if (!g.techDetectPool) g.techDetectPool = { slots: [], queue: [], seq: 0 };
  const p = g.techDetectPool;
  while (p.slots.length < size()) p.slots.push(spawn(p));
  return p;
}

// Detects technologies from input; when the full page html is passed, also extracts its site text (site-text.js).
export function detectInThread(input: Input, html?: string): Promise<Out> {
  const p = pool();
  return new Promise<Out>((resolve, reject) => {
    p.queue.push({ id: ++p.seq, input, html, resolve, reject });
    next(p);
  });
}
