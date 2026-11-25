import mongoose from "mongoose";
import type { ChangeStream, ResumeToken, Timestamp } from "mongodb";
import type { Cluster } from "@/lib/search/engine/cluster";
import { SOURCE_FIELDS, toIndexDoc } from "@/lib/search/engine/doc";
import type { PeopleStore, PersonSrc } from "@/lib/search/engine/people";

type State = { status: "idle" | "loading" | "live" | "paused" | "error"; lastId: string | null; loaded: number; startOp: unknown; resumeToken: ResumeToken | null; liveEvents: number; lastEventAt: string | null; loadStartedAt: string | null; loadFinishedAt: string | null; error: string; embedder: string };
const EMPTY: State = { status: "idle", lastId: null, loaded: 0, startOp: null, resumeToken: null, liveEvents: 0, lastEventAt: null, loadStartedAt: null, loadFinishedAt: null, error: "", embedder: "" };
const LOAD_BATCH = Number(process.env.SEARCH_LOAD_BATCH || 2000);
const FLUSH_MS = 1500;
const MAX_PENDING = 1000;
const COMPACT_DELTA = Number(process.env.SEARCH_COMPACT_DELTA || 50_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function connect(uri: string): Promise<mongoose.Connection> {
  return mongoose.createConnection(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 10_000, socketTimeoutMS: 120_000, compressors: ["zlib"] }).asPromise();
}

export class Sync {
  private harvest: mongoose.Connection | null = null;
  private main: mongoose.Connection | null = null;
  private stream: ChangeStream | null = null;
  private pending = new Map<string, Record<string, unknown> | null>();
  private lastToken: ResumeToken | null = null;
  private flushing = false;
  private st: State = { ...EMPTY };
  private stopped = false;
  peopleStatus = { lastRunAt: "", rows: 0, error: "" };

  constructor(private cluster: Cluster, private people: PeopleStore) {}

  private async load() {
    const raw = await this.cluster.meta("sync");
    this.st = { ...EMPTY, ...(raw ? JSON.parse(raw) : {}) };
    const so = this.st.startOp as { t?: number; i?: number } | null;
    this.st.startOp = so && typeof so.t === "number" ? new mongoose.mongo.Timestamp({ t: so.t, i: so.i || 0 }) : null;
  }
  private async save(patch: Partial<State>) {
    Object.assign(this.st, patch);
    const ts = this.st.startOp as Timestamp | null;
    const out = { ...this.st, startOp: ts && typeof ts.getHighBits === "function" ? { t: ts.getHighBitsUnsigned(), i: ts.getLowBitsUnsigned() } : null };
    await this.cluster.setMeta("sync", JSON.stringify(out));
  }
  status() { const { resumeToken: _r, startOp: _s, ...rest } = this.st; void _r; void _s; return rest; }

  private col() { return this.harvest!.collection("master_companies"); }

  async start() {
    await this.load();
    const huri = (process.env.HARVEST_MONGO_URI || "").trim();
    const muri = (process.env.MONGO_URI || process.env.MONGODB_URI || "").trim();
    if (huri) this.harvest = await connect(huri);
    if (muri) this.main = await connect(muri);
    if (this.harvest && this.st.status === "idle" && (process.env.SEARCH_AUTOLOAD || "on") !== "off") await this.startFull("auto");
    void this.companiesLoop();
    void this.peopleLoop();
    void this.compactLoop();
  }

  async startFull(by: string) {
    if (!this.harvest) throw new Error("HARVEST_MONGO_URI is not set");
    const hello = await this.harvest.db!.admin().command({ hello: 1 }) as { operationTime?: Timestamp };
    this.stopStream();
    await this.save({ ...EMPTY, status: "loading", startOp: hello.operationTime || null, loadStartedAt: new Date().toISOString(), embedder: this.cluster.embedder.name, error: "" });
    console.log(`[search-sync] full load started by ${by}`);
  }
  async pause() { this.stopStream(); await this.save({ status: "paused" }); }
  async resume() { await this.save({ status: this.st.loadFinishedAt ? "live" : "loading", error: "" }); }

  private projection() { const p: Record<string, 1> = {}; for (const f of SOURCE_FIELDS.split(" ")) p[f] = 1; return p; }

  private async loadStep(): Promise<number> {
    const q: Record<string, unknown> = this.st.lastId ? { _id: { $gt: new mongoose.Types.ObjectId(this.st.lastId) } } : {};
    const rows = await this.col().find(q, { projection: this.projection() }).sort({ _id: 1 }).limit(LOAD_BATCH).toArray();
    if (!rows.length) {
      await this.cluster.compact(1);
      await this.cluster.optimize();
      await this.save({ status: "live", loadFinishedAt: new Date().toISOString(), error: "" });
      return 1000;
    }
    await this.cluster.upsert(rows.map((r) => toIndexDoc(r as never)), true);
    await this.save({ lastId: String(rows[rows.length - 1]._id), loaded: this.st.loaded + rows.length });
    return Math.max(0, Number(process.env.SEARCH_LOAD_PAUSE_MS) || 0);
  }

  private stopStream() {
    if (this.stream) { void this.stream.close().catch(() => undefined); this.stream = null; }
    this.pending = new Map();
  }

  private async flush() {
    if (this.flushing || this.pending.size === 0) return;
    this.flushing = true;
    const batch = this.pending;
    const token = this.lastToken;
    this.pending = new Map();
    try {
      const ups: Array<Record<string, unknown>> = [];
      const dels: string[] = [];
      for (const [id, doc] of batch) { if (doc) ups.push(doc); else dels.push(id); }
      if (ups.length) await this.cluster.upsert(ups.map((d) => toIndexDoc(d as never)));
      if (dels.length) await this.cluster.remove(dels);
      await this.save({ resumeToken: token, lastEventAt: new Date().toISOString(), liveEvents: this.st.liveEvents + batch.size, error: "" });
    } catch (e) {
      for (const [id, doc] of batch) if (!this.pending.has(id)) this.pending.set(id, doc);
      await this.save({ error: e instanceof Error ? e.message.slice(0, 300) : String(e) }).catch(() => undefined);
    } finally {
      this.flushing = false;
    }
  }

  private openStream() {
    const opts: Record<string, unknown> = { fullDocument: "updateLookup" };
    if (this.st.resumeToken) opts.resumeAfter = this.st.resumeToken;
    else if (this.st.startOp) opts.startAtOperationTime = this.st.startOp;
    const s = this.col().watch([{ $match: { operationType: { $in: ["insert", "update", "replace", "delete"] } } }], opts);
    this.stream = s;
    s.on("change", (ch: { _id: ResumeToken; operationType: string; documentKey?: { _id: unknown }; fullDocument?: Record<string, unknown> | null }) => {
      this.lastToken = ch._id;
      const id = String(ch.documentKey?._id ?? "");
      if (!id) return;
      this.pending.set(id, ch.operationType === "delete" || !ch.fullDocument ? null : ch.fullDocument);
      if (this.pending.size >= MAX_PENDING) void this.flush();
    });
    s.on("error", (e: Error & { code?: number; codeName?: string }) => {
      this.stream = null;
      const lost = e.code === 286 || e.code === 280 || e.codeName === "ChangeStreamHistoryLost" || e.codeName === "InvalidResumeToken";
      console.error(`[search-sync] change stream error (code ${e.code ?? "?"} ${e.codeName ?? ""}): ${e.message}`);
      void this.save({ error: `Live updates stopped: ${String(e.message).slice(0, 200)}${lost ? " (resume point lost, reloading)" : ""}` })
        .then(() => (lost ? this.startFull("history-lost") : undefined)).catch(() => undefined);
    });
  }

  private async companiesLoop() {
    while (!this.stopped) {
      let wait = 10_000;
      try {
        if (!this.harvest) wait = 60_000;
        else if (this.st.status === "loading") { this.stopStream(); wait = await this.loadStep(); }
        else if (this.st.status === "live") { if (!this.stream) this.openStream(); await this.flush(); wait = FLUSH_MS; }
        else this.stopStream();
      } catch (e) {
        console.error("[search-sync]", e instanceof Error ? e.message : e);
        await this.save({ error: e instanceof Error ? e.message.slice(0, 300) : String(e) }).catch(() => undefined);
        wait = 30_000;
      }
      if (wait) await sleep(wait);
    }
  }

  private async peopleLoop() {
    while (!this.stopped) {
      let wait = Number(process.env.SEARCH_PEOPLE_EVERY_MS || 120_000);
      try {
        if (!this.main) { await sleep(60_000); continue; }
        const since = Number(this.people.meta("updated_since") || 0);
        const col = this.main.collection("contactdirectories");
        const rows = await col.find({ updatedAt: { $gt: new Date(since) } }, { projection: { key: 1, fullName: 1, firstName: 1, lastName: 1, title: 1, domain: 1, company: 1, linkedinKey: 1, email: 1, emailStatus: 1, phone: 1, updatedAt: 1 } })
          .sort({ updatedAt: 1 }).limit(5000).toArray() as unknown as PersonSrc[];
        if (rows.length) {
          this.people.upsert(rows);
          const last = rows[rows.length - 1].updatedAt;
          this.people.setMeta("updated_since", String(last ? new Date(last).getTime() : since));
          if (rows.length === 5000) wait = 0;
        }
        this.peopleStatus = { lastRunAt: new Date().toISOString(), rows: this.people.count(), error: "" };
      } catch (e) {
        this.peopleStatus.error = e instanceof Error ? e.message.slice(0, 300) : String(e);
        wait = 60_000;
      }
      if (wait) await sleep(wait);
    }
  }

  private async compactLoop() {
    while (!this.stopped) {
      await sleep(Number(process.env.SEARCH_COMPACT_EVERY_MS || 600_000));
      if (this.st.status !== "live") continue;
      try { await this.cluster.compact(COMPACT_DELTA); } catch (e) { console.error("[search-compact]", e instanceof Error ? e.message : e); }
    }
  }

  async stop() {
    this.stopped = true;
    this.stopStream();
    await this.harvest?.close().catch(() => undefined);
    await this.main?.close().catch(() => undefined);
  }
}
