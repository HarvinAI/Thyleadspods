import type { ChangeStream, ResumeToken, Timestamp } from "mongodb";
import { connectHarvestDB, harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { SOLR_SOURCE_FIELDS, ensureSolrSchema, solrCommit, solrConfigured, solrCount, solrDelete, solrDeleteAll, solrUpsert, toSolrDoc } from "@/lib/search/solr";

// Keeps the Solr search copy of master_companies current (docs/SOLR-SEARCH-PLAN.md, Phase 4).
//   loading: full load in _id order, LOAD_BATCH companies per Solr request, resumable (lastId in harvest_meta).
//   live:    a MongoDB change stream on master_companies; inserts/updates are re-sent whole, deletes removed,
//            batched for FLUSH_MS. The resume token is saved after every batch, so a restart continues where it
//            stopped. Before the full load starts, the cluster time is recorded, and the change stream starts
//            from it: changes made during the load aren't lost. If the token is too old (oplog rolled over),
//            it falls back to a fresh full load.
// Started/paused from the Harvest Search page (superadmin). Runs in the worker; SOLR_SYNC=off disables it.

const META = "harvest_meta";
const META_ID = "solr_sync";
const LOAD_BATCH = 1000;
const FLUSH_MS = 1000;
const MAX_PENDING = 500;

export type SolrSyncState = {
  status: "idle" | "loading" | "live" | "paused" | "error";
  lastId: unknown; loaded: number; startOp: Timestamp | null; resumeToken: ResumeToken | null;
  liveEvents: number; lastEventAt: Date | null; loadStartedAt: Date | null; loadFinishedAt: Date | null; error: string; updatedBy: string;
};
const EMPTY: SolrSyncState = { status: "idle", lastId: null, loaded: 0, startOp: null, resumeToken: null, liveEvents: 0, lastEventAt: null, loadStartedAt: null, loadFinishedAt: null, error: "", updatedBy: "" };

export const solrSyncEnabled = () => (process.env.SOLR_SYNC || "on").toLowerCase() !== "off";

async function meta() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db.collection<SolrSyncState & { _id: string }>(META);
}
async function state(): Promise<SolrSyncState> {
  const d = await (await meta()).findOne({ _id: META_ID });
  return { ...EMPTY, ...(d || {}) };
}
const save = async (set: Partial<SolrSyncState>) => { await (await meta()).updateOne({ _id: META_ID }, { $set: set }, { upsert: true }); };

// ---------- control (called from the API) ----------

// Full (re)load: clears the Solr copy, records the cluster time, then loads every company.
export async function startFullLoad(actor: string) {
  const conn = await connectHarvestDB();
  const hello = await conn.db!.admin().command({ hello: 1 }) as { operationTime?: Timestamp };
  await ensureSolrSchema();
  await solrDeleteAll();
  stopStream();
  await save({ ...EMPTY, status: "loading", startOp: hello.operationTime || null, loadStartedAt: new Date(), updatedBy: actor });
}
export async function pauseSync(actor: string) {
  stopStream();
  await save({ status: "paused", updatedBy: actor });
}
// Resume after a pause: back to the load if it hadn't finished, else to live updates from the saved token.
export async function resumeSync(actor: string) {
  const st = await state();
  await save({ status: st.loadFinishedAt ? "live" : "loading", error: "", updatedBy: actor });
}

export async function solrSyncStatus() {
  const st = await state();
  const MC = await masterCompanies();
  const [mongo, solr] = await Promise.all([
    MC.estimatedDocumentCount(),
    solrConfigured() ? solrCount().catch((e: Error) => e.message) : Promise.resolve(null),
  ]);
  return {
    configured: solrConfigured(), enabled: solrSyncEnabled(), mongo, solr,
    state: { status: st.status, loaded: st.loaded, liveEvents: st.liveEvents, lastEventAt: st.lastEventAt, loadStartedAt: st.loadStartedAt, loadFinishedAt: st.loadFinishedAt, error: st.error },
  };
}

// ---------- full load ----------

async function loadStep(st: SolrSyncState): Promise<number> {
  const MC = await masterCompanies();
  const q: Record<string, unknown> = st.lastId ? { _id: { $gt: st.lastId } } : {};
  const rows = await MC.find(q).sort({ _id: 1 }).limit(LOAD_BATCH).select(SOLR_SOURCE_FIELDS).lean<Array<{ _id: unknown }>>();
  if (rows.length === 0) {
    await solrCommit();
    await save({ status: "live", loadFinishedAt: new Date(), error: "" });
    return 500;
  }
  await solrUpsert(rows.map((r) => toSolrDoc(r as Parameters<typeof toSolrDoc>[0])), 30_000);
  await (await meta()).updateOne({ _id: META_ID }, { $set: { lastId: rows[rows.length - 1]._id }, $inc: { loaded: rows.length } });
  return 50;
}

// ---------- live updates ----------

let stream: ChangeStream | null = null;
let pending = new Map<string, Record<string, unknown> | null>(); // id -> doc to upsert, or null to delete
let lastToken: ResumeToken | null = null;
let flushing = false;

function stopStream() {
  if (stream) { void stream.close().catch(() => undefined); stream = null; }
  pending = new Map();
}

async function flush() {
  if (flushing || pending.size === 0) return;
  flushing = true;
  const batch = pending;
  const token = lastToken;
  pending = new Map();
  try {
    const ups: Array<Record<string, unknown>> = [];
    const dels: string[] = [];
    for (const [id, doc] of batch) { if (doc) ups.push(doc); else dels.push(id); }
    await solrUpsert(ups);
    await solrDelete(dels);
    await (await meta()).updateOne({ _id: META_ID }, { $set: { resumeToken: token, lastEventAt: new Date(), error: "" }, $inc: { liveEvents: batch.size } });
  } catch (e) {
    // Put the batch back (newer events for the same company win) and retry on the next flush.
    for (const [id, doc] of batch) if (!pending.has(id)) pending.set(id, doc);
    await save({ error: e instanceof Error ? e.message.slice(0, 300) : String(e) }).catch(() => undefined);
  } finally {
    flushing = false;
  }
}

async function openStream(st: SolrSyncState) {
  const MC = await masterCompanies();
  const opts: Record<string, unknown> = { fullDocument: "updateLookup" };
  if (st.resumeToken) opts.resumeAfter = st.resumeToken;
  else if (st.startOp) opts.startAtOperationTime = st.startOp;
  const s = MC.collection.watch([{ $match: { operationType: { $in: ["insert", "update", "replace", "delete"] } } }], opts);
  stream = s;
  s.on("change", (ch: { _id: ResumeToken; operationType: string; documentKey?: { _id: unknown }; fullDocument?: Record<string, unknown> | null }) => {
    lastToken = ch._id;
    const id = String(ch.documentKey?._id ?? "");
    if (!id) return;
    if (ch.operationType === "delete" || !ch.fullDocument) pending.set(id, null);
    else pending.set(id, toSolrDoc(ch.fullDocument as Parameters<typeof toSolrDoc>[0]));
    if (pending.size >= MAX_PENDING) void flush();
  });
  s.on("error", (e: Error & { code?: number; codeName?: string }) => {
    stream = null;
    // 40573: change streams need a replica set; a standalone MongoDB can't send live updates. Stop retrying
    // (the loaded copy stays searchable) until MongoDB runs as a replica set and sync is resumed.
    if (e.code === 40573 || /replica set/i.test(e.message || "")) {
      void save({ status: "paused", error: "Live updates need the harvest MongoDB to run as a replica set (it is standalone). The loaded companies stay searchable but won't refresh; after converting MongoDB, click Resume." }).catch(() => undefined);
      return;
    }
    // ChangeStreamHistoryLost (286) / InvalidResumeToken: the saved point is gone from the oplog; reload fully.
    const lost = e.code === 286 || e.code === 280 || /resume|history/i.test(e.message || "");
    void save({ error: `Live updates stopped: ${e.message?.slice(0, 200)}${lost ? " (resume point lost: starting a full reload)" : ""}` })
      .then(() => (lost ? startFullLoad("system") : undefined)).catch(() => undefined);
  });
}

// ---------- loop ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tick(): Promise<number> {
  if (!harvestDbConfigured() || !solrConfigured()) return 60_000;
  const st = await state();
  if (st.status === "loading") { stopStream(); return loadStep(st); }
  if (st.status === "live") {
    if (!stream) await openStream(st);
    await flush();
    return FLUSH_MS;
  }
  stopStream();
  return 10_000;
}

let started = false;
export function startSolrSyncWorker() {
  if (started) return;
  started = true;
  void (async () => {
    for (;;) {
      let wait = 10_000;
      try {
        wait = await tick();
      } catch (e) {
        console.error("[solr-sync]", e instanceof Error ? e.message : e);
        await save({ error: e instanceof Error ? e.message.slice(0, 300) : String(e) }).catch(() => undefined);
        wait = 30_000;
      }
      await sleep(wait);
    }
  })();
}
