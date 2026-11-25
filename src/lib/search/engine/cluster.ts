import os from "node:os";
import { Worker } from "node:worker_threads";
import type { Embedder } from "@/lib/search/engine/embed";
import { hash32 } from "@/lib/search/engine/text";
import type { CompanyHit, Filters, IndexDoc, ShardCandidate } from "@/lib/search/engine/types";
import type { ShardStats } from "@/lib/search/engine/shard";

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
type Hit = CompanyHit & { id: number; shard: number; graph: number };

class WorkerHandle {
  private w: Worker;
  private seq = 0;
  private pending = new Map<number, Pending>();
  ready: Promise<void>;
  constructor(entry: string, data: unknown, execArgv: string[]) {
    this.w = new Worker(entry, { workerData: data, execArgv });
    this.ready = new Promise((res, rej) => {
      this.w.once("error", rej);
      this.w.on("message", (m: { ready?: boolean; id?: number; ok?: boolean; value?: unknown; error?: string }) => {
        if (m.ready) { res(); return; }
        const p = this.pending.get(m.id as number);
        if (!p) return;
        this.pending.delete(m.id as number);
        if (m.ok) p.resolve(m.value); else p.reject(new Error(m.error));
      });
    });
    this.w.on("error", (e) => { for (const p of this.pending.values()) p.reject(e); this.pending.clear(); });
  }
  call<T>(op: string, shard?: number, args?: unknown[]): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.w.postMessage({ id, op, shard, args });
    });
  }
  terminate() { return this.w.terminate(); }
}

export type ClusterOptions = { dir: string; shards: number; workers?: number; embedder: Embedder; entry: string; execArgv?: string[] };

export type RankedCompany = CompanyHit & { kwRank: number | null; vecRank: number | null; similarity: number | null };

export class Cluster {
  readonly shards: number;
  readonly embedder: Embedder;
  private workers: WorkerHandle[] = [];
  private owner: number[] = [];
  private vocab: string[] = [];
  private vocabAt = 0;

  private constructor(o: ClusterOptions) { this.shards = o.shards; this.embedder = o.embedder; }

  static async open(o: ClusterOptions): Promise<Cluster> {
    const c = new Cluster(o);
    const nw = Math.max(1, Math.min(o.shards, o.workers || os.availableParallelism?.() || os.cpus().length));
    const groups: number[][] = Array.from({ length: nw }, () => []);
    for (let s = 0; s < o.shards; s++) { groups[s % nw].push(s); c.owner[s] = s % nw; }
    c.workers = groups.map((g) => new WorkerHandle(o.entry, { dir: o.dir, shards: g, dim: o.embedder.dim, role: "shard" }, o.execArgv || []));
    await Promise.all(c.workers.map((w) => w.ready));
    return c;
  }

  shardOf(oid: string) { return hash32(oid) % this.shards; }
  private on<T>(shard: number, op: string, args?: unknown[]) { return this.workers[this.owner[shard]].call<T>(op, shard, args); }
  private all<T>(op: string, args?: unknown[]) { return Promise.all(Array.from({ length: this.shards }, (_, s) => this.on<T>(s, op, args))); }

  async upsert(docs: IndexDoc[], defer = false) {
    if (!docs.length) return;
    const vecs: Array<Float32Array | null> = new Array(docs.length).fill(null);
    const B = this.embedder.batch;
    for (let i = 0; i < docs.length; i += B) {
      const slice = docs.slice(i, i + B);
      const idx = slice.map((d, j) => (d.profile.trim() ? i + j : -1)).filter((x) => x >= 0);
      if (!idx.length) continue;
      const out = await this.embedder.embed(idx.map((x) => docs[x].profile), "doc");
      idx.forEach((x, j) => { vecs[x] = out[j] || null; });
    }
    const by = new Map<number, Array<{ doc: IndexDoc; vec: number[] | null }>>();
    docs.forEach((d, i) => { const s = this.shardOf(d.oid); if (!by.has(s)) by.set(s, []); by.get(s)!.push({ doc: d, vec: vecs[i] ? Array.from(vecs[i]!) : null }); });
    await Promise.all([...by].map(([s, list]) => this.on(s, "upsert", [list, defer])));
  }

  async remove(oids: string[]) {
    const by = new Map<number, string[]>();
    for (const o of oids) { const s = this.shardOf(o); if (!by.has(s)) by.set(s, []); by.get(s)!.push(o); }
    await Promise.all([...by].map(([s, list]) => this.on(s, "remove", [list])));
  }

  async count(f?: Filters) { return (await this.all<number>("count", [f])).reduce((a, b) => a + b, 0); }
  async stats() { return (await Promise.all(this.workers.map((w) => w.call<ShardStats[]>("stats")))).flat().sort((a, b) => a.shard - b.shard); }
  async compact(minDelta = 0) {
    const out: Array<{ shard: number; vectors: number; ms: number }> = [];
    for (let s = 0; s < this.shards; s++) {
      if ((await this.on<number>(s, "deltaSize")) < minDelta) continue;
      out.push({ shard: s, ...(await this.on<{ vectors: number; ms: number }>(s, "compact")) });
    }
    return out;
  }
  async optimize() { await this.all("optimize"); await this.all("checkpoint"); }
  async meta(k: string) { return this.on<string | null>(0, "meta", [k]); }
  async setMeta(k: string, v: string) { await this.on(0, "setMeta", [k, v]); }

  async techVocab(): Promise<string[]> {
    if (this.vocab.length && Date.now() - this.vocabAt < 3_600_000) return this.vocab;
    const lists = await this.all<string[]>("techVocab");
    const seen = new Set<string>();
    for (const l of lists) for (const t of l) seen.add(t);
    this.vocab = [...seen];
    this.vocabAt = Date.now();
    return this.vocab;
  }

  private async hydrate(cands: Array<{ id: number; shard: number }>): Promise<Map<string, Hit>> {
    const by = new Map<number, number[]>();
    for (const c of cands) { if (!by.has(c.shard)) by.set(c.shard, []); by.get(c.shard)!.push(c.id); }
    const rows = (await Promise.all([...by].map(([s, ids]) => this.on<Hit[]>(s, "hydrate", [ids])))).flat();
    return new Map(rows.map((r) => [`${r.shard}:${r.id}`, r]));
  }

  async search(o: { text: string[]; semantic: string; filters?: Filters; limit: number; offset: number }): Promise<{ total: number; matched: number; companies: RankedCompany[]; tookMs: { keyword: number; vector: number; merge: number } }> {
    const sem = o.semantic.trim();
    if (!o.text.length && !sem) {
      const b = await this.browse(o.filters, o.limit, o.offset);
      return { total: b.total, matched: b.total, companies: b.companies, tookMs: { keyword: 0, vector: 0, merge: 0 } };
    }
    const pool = Math.min(1000, Math.max(100, (o.offset + o.limit) * 3));
    const t0 = Date.now();
    let t1 = t0, t2 = t0;
    const kwP = o.text.length ? this.all<ShardCandidate[]>("keyword", [o.text, o.filters, pool]).then((x) => { t1 = Date.now(); return x.flat(); }) : Promise.resolve([] as ShardCandidate[]);
    const vecP = sem ? this.embedder.embed([sem], "query").then(([q]) => this.all<ShardCandidate[]>("vector", [Array.from(q), o.filters, pool])).then((x) => { t2 = Date.now(); return x.flat(); }) : Promise.resolve([] as ShardCandidate[]);
    const [kw, vec, total] = await Promise.all([kwP, vecP, this.count(o.filters)]);
    const t3 = Date.now();
    const keyOf = (c: { shard: number; id: number }) => `${c.shard}:${c.id}`;
    const fused = new Map<string, { shard: number; id: number; rrf: number; kwRank: number | null; vecRank: number | null; sim: number | null }>();
    const K = 60;
    const vecW = o.text.length ? 0.8 : 1;
    const add = (list: ShardCandidate[], w: number, which: "kwRank" | "vecRank") => {
      list.sort((a, b) => b.s - a.s).slice(0, pool).forEach((c, i) => {
        const k = keyOf(c);
        const e = fused.get(k) || { shard: c.shard, id: c.id, rrf: 0, kwRank: null, vecRank: null, sim: null };
        e.rrf += w / (K + i + 1);
        e[which] = i + 1;
        if (which === "vecRank") e.sim = Number(c.s.toFixed(3));
        fused.set(k, e);
      });
    };
    const floor = Number(process.env.SEARCH_VECTOR_MIN ?? 0.2);
    add(kw, 1, "kwRank");
    add(vec.filter((c) => c.s >= floor), vecW, "vecRank");
    const top = [...fused.values()].sort((a, b) => b.rrf - a.rrf).slice(0, pool);
    const rows = await this.hydrate(top);
    const scored: RankedCompany[] = [];
    for (const e of top) {
      const r = rows.get(keyOf(e));
      if (!r) continue;
      const size = r.employees && r.employees > 0 ? Math.log10(r.employees) : 0;
      const both = e.kwRank !== null && e.vecRank !== null ? 0.1 : 0;
      const boost = 1 + 0.03 * size + 0.05 * Math.max(-1, Math.min(2, r.graph)) + both;
      const why: string[] = [];
      if (e.kwRank !== null) why.push(`keyword match #${e.kwRank}`);
      if (e.vecRank !== null) why.push(`similar meaning #${e.vecRank}`);
      if (r.graph > 0.5) why.push("parent of a company group");
      const { graph: _g, ...hit } = r;
      void _g;
      scored.push({ ...hit, score: Number((e.rrf * boost * 1000).toFixed(3)), why, kwRank: e.kwRank, vecRank: e.vecRank, similarity: e.sim });
    }
    const out = collapse(scored.sort((a, b) => b.score - a.score));
    return { total, matched: out.length, companies: out.slice(o.offset, o.offset + o.limit), tookMs: { keyword: t1 - t0, vector: t2 - t0, merge: Date.now() - t3 } };
  }

  async browse(f: Filters | undefined, limit: number, offset: number): Promise<{ total: number; companies: RankedCompany[] }> {
    const want = Math.min(5000, offset + limit) + 20;
    const [lists, total] = await Promise.all([this.all<Array<{ id: number; shard: number; e: number }>>("browse", [f, want]), this.count(f)]);
    const top = lists.flat().sort((a, b) => b.e - a.e).slice(0, want);
    const rows = await this.hydrate(top);
    const hits = collapse(top.map((t) => rows.get(`${t.shard}:${t.id}`)).filter((x): x is Hit => !!x).map(({ graph: _g, ...r }) => { void _g; return { ...r, score: 0, why: ["largest first"], kwRank: null, vecRank: null, similarity: null }; }));
    return { total, companies: hits.slice(offset, offset + limit) };
  }

  async names(q: string, k = 10, mode: "fuzzy" | "suggest" = "fuzzy"): Promise<CompanyHit[]> {
    const lists = await this.all<Array<{ id: number; shard: number; d: number; employees: number }>>(mode, [q, k]);
    const top = lists.flat().sort((a, b) => a.d - b.d || b.employees - a.employees).slice(0, k * 2);
    const rows = await this.hydrate(top);
    const hits: CompanyHit[] = [];
    top.forEach((t, i) => {
      const r = rows.get(`${t.shard}:${t.id}`);
      if (!r) return;
      const { graph: _g, id: _i, shard: _s, ...h } = r;
      void _g; void _i; void _s;
      hits.push({ ...h, score: Number((1 / (i + 1)).toFixed(3)), why: [t.d === 0 ? (mode === "suggest" ? "name starts with" : "name") : `name (${t.d} edit${t.d === 1 ? "" : "s"})`] });
    });
    return collapse(hits).slice(0, k);
  }

  async close() { await Promise.all(this.workers.map((w) => w.call("close").catch(() => undefined))); await Promise.all(this.workers.map((w) => w.terminate())); }
}

function collapse<T extends CompanyHit>(list: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const c of list) {
    const k = c.domain || `oid:${c.oid}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}
