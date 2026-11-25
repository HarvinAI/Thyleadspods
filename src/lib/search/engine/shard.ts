import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { Index } from "usearch";
import { ftsQuery, hash32, levenshtein, normName, trigrams } from "@/lib/search/engine/text";
import type { CompanyHit, Filters, IndexDoc, ShardCandidate } from "@/lib/search/engine/types";

const W_NAME = 3, W_KW = 4, W_SPEC = 2, W_SITE = 2, W_ABOUT = 0.6;
const RANK = `bm25(${W_NAME}, ${W_KW}, ${W_SPEC}, ${W_SITE}, ${W_ABOUT})`;
const EXACT_MAX = 20_000;

class Dict {
  private map = new Map<string, number>([["", 0]]);
  private list = [""];
  code(s: string): number { let c = this.map.get(s); if (c === undefined) { c = this.list.length; this.map.set(s, c); this.list.push(s); } return c; }
  find(s: string): number { return this.map.get(s) ?? -1; }
}

class Lists {
  data = new Uint16Array(1 << 16);
  used = 0;
  off = new Uint32Array(0);
  len = new Uint16Array(0);
  grow(n: number) {
    if (n <= this.off.length) return;
    const size = Math.max(n, Math.ceil(this.off.length * 1.5), 1024);
    const o = new Uint32Array(size); o.set(this.off); this.off = o;
    const l = new Uint16Array(size); l.set(this.len); this.len = l;
  }
  set(id: number, codes: number[]) {
    this.grow(id + 1);
    if (codes.length <= this.len[id]) { this.data.set(codes, this.off[id]); this.len[id] = codes.length; return; }
    if (this.used + codes.length > this.data.length) { const d = new Uint16Array(Math.max(this.data.length * 2, this.used + codes.length + 65536)); d.set(this.data.subarray(0, this.used)); this.data = d; }
    this.data.set(codes, this.used); this.off[id] = this.used; this.len[id] = codes.length; this.used += codes.length;
  }
  has(id: number, code: number): boolean { const o = this.off[id], n = this.len[id]; for (let i = 0; i < n; i++) if (this.data[o + i] === code) return true; return false; }
}

type Cols = {
  alive: Uint8Array; country: Uint16Array; industry: Uint16Array; employees: Int32Array; founded: Int16Array;
  revMin: Float32Array; revMax: Float32Array; domainHash: Uint32Array; hasParent: Uint8Array; graph: Float32Array; stale: Uint8Array;
};

type Row = {
  id: number; oid: string; name: string; name_norm: string; domain: string; linkedin: string; industry: string; country: string; city: string;
  employees: number; founded: number; tech: string; keywords: string; parent_name: string; graph: number;
};

export type ShardStats = { shard: number; companies: number; vectors: number; delta: number; maxId: number; dbBytes: number; vecBytes: number };

export class Shard {
  readonly n: number;
  private dir: string;
  private dim: number;
  private db: DatabaseSync;
  private st: Record<string, StatementSync> = {};
  private cols!: Cols;
  private size = 0;
  private maxId = 0;
  private aliveCount = 0;
  private countries = new Dict();
  private industries = new Dict();
  private techDict = new Dict();
  private staffDict = new Dict();
  private tech = new Lists();
  private staff = new Lists();
  private main: Index | null = null;
  private delta: Index;
  private deltaCount = 0;
  private vfd: number;
  private mask: Uint8Array | null = null;
  private maskCache = new Map<string, { mask: Uint8Array; count: number }>();

  constructor(dir: string, n: number, dim: number) {
    this.dir = dir; this.n = n; this.dim = dim;
    fs.mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, `shard-${n}.db`));
    this.db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA page_size=8192; PRAGMA cache_size=-${Number(process.env.SEARCH_SQLITE_CACHE_MB || 16) * 1024}; PRAGMA temp_store=MEMORY;
      CREATE TABLE IF NOT EXISTS company(id INTEGER PRIMARY KEY AUTOINCREMENT, oid TEXT NOT NULL UNIQUE, name TEXT, name_norm TEXT, domain TEXT, linkedin TEXT,
        industry TEXT, categories TEXT, country TEXT, city TEXT, staff TEXT, employees INTEGER, founded INTEGER, rev_min REAL, rev_max REAL, type TEXT,
        tech TEXT, keywords TEXT, parent_oid TEXT, parent_name TEXT, family_oid TEXT, child_count INTEGER, graph REAL, seen_at INTEGER, vseq INTEGER DEFAULT 0);
      CREATE INDEX IF NOT EXISTS company_name ON company(name_norm);
      CREATE INDEX IF NOT EXISTS company_vseq ON company(vseq);
      CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(name, keywords, specialties, site, about, content='', contentless_delete=1, tokenize='porter unicode61 remove_diacritics 2', prefix='2 3');
      CREATE VIRTUAL TABLE IF NOT EXISTS name_tri USING fts5(name_norm, content='', contentless_delete=1, tokenize='trigram');
      CREATE TABLE IF NOT EXISTS tomb(id INTEGER PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
    `);
    this.db.function("ok", { deterministic: false, directOnly: true }, (id: unknown) => (this.mask && this.mask[Number(id)] ? 1 : 0));
    const p = (k: string, sql: string) => { this.st[k] = this.db.prepare(sql); };
    p("byOid", "SELECT id FROM company WHERE oid = ?");
    p("ins", `INSERT INTO company(oid, name, name_norm, domain, linkedin, industry, categories, country, city, staff, employees, founded, rev_min, rev_max, type, tech, keywords, parent_oid, parent_name, family_oid, child_count, graph, seen_at, vseq)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    p("upd", `UPDATE company SET name=?, name_norm=?, domain=?, linkedin=?, industry=?, categories=?, country=?, city=?, staff=?, employees=?, founded=?, rev_min=?, rev_max=?, type=?, tech=?, keywords=?, parent_oid=?, parent_name=?, family_oid=?, child_count=?, graph=?, seen_at=?, vseq=? WHERE id=?`);
    p("del", "DELETE FROM company WHERE id = ?");
    p("ftsDel", "DELETE FROM fts WHERE rowid = ?");
    p("ftsIns", "INSERT INTO fts(rowid, name, keywords, specialties, site, about) VALUES (?,?,?,?,?,?)");
    p("triDel", "DELETE FROM name_tri WHERE rowid = ?");
    p("triIns", "INSERT INTO name_tri(rowid, name_norm) VALUES (?,?)");
    p("tomb", "INSERT OR IGNORE INTO tomb(id) VALUES (?)");
    p("kw", `SELECT rowid AS id, -rank AS s FROM fts WHERE fts MATCH ? AND rank MATCH '${RANK}' ORDER BY rank LIMIT ?`);
    p("kwOk", `SELECT rowid AS id, -rank AS s FROM fts WHERE fts MATCH ? AND rank MATCH '${RANK}' AND ok(rowid) ORDER BY rank LIMIT ?`);
    p("tri", "SELECT rowid AS id FROM name_tri WHERE name_tri MATCH ? ORDER BY rank LIMIT 400");
    p("near", "SELECT id, name_norm, employees FROM company WHERE name_norm >= ? AND name_norm < ? AND length(name_norm) BETWEEN ? AND ? LIMIT 4000");
    p("prefix", "SELECT id, name_norm, employees FROM company WHERE name_norm >= ? AND name_norm < ? LIMIT 2000");
    p("nameOf", "SELECT name_norm, employees FROM company WHERE id = ?");
    p("row", "SELECT id, oid, name, name_norm, domain, linkedin, industry, country, city, employees, founded, tech, keywords, parent_name, graph FROM company WHERE id = ?");
    p("getMeta", "SELECT v FROM meta WHERE k = ?");
    p("setMeta", "INSERT INTO meta(k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v");
    this.vfd = fs.openSync(path.join(dir, `shard-${n}.i8`), fs.existsSync(path.join(dir, `shard-${n}.i8`)) ? "r+" : "w+");
    this.delta = this.newIndex();
    this.loadColumns();
    this.openMain();
    this.loadDelta();
  }

  private newIndex() {
    return new Index({ dimensions: this.dim, metric: "cos", quantization: "i8", connectivity: Number(process.env.SEARCH_HNSW_M || 24), expansion_add: Number(process.env.SEARCH_HNSW_EF_ADD || 128), expansion_search: Number(process.env.SEARCH_HNSW_EF || 256) } as never);
  }
  private get mainPath() { return path.join(this.dir, `shard-${this.n}.usearch`); }
  meta(k: string): string | null { const r = this.st.getMeta.get(k) as { v: string } | undefined; return r ? r.v : null; }
  setMeta(k: string, v: string) { this.st.setMeta.run(k, v); }

  private alloc(n: number) {
    const cur = this.cols?.alive.length || 0;
    if (n <= cur) return;
    const size = Math.max(n, Math.ceil(cur * 1.5), 4096);
    const grow = <T extends Uint8Array | Uint16Array | Int32Array | Int16Array | Float32Array | Uint32Array>(old: T | undefined, C: new (n: number) => T, fill?: number): T => { const a = new C(size); if (fill !== undefined) (a as unknown as { fill(v: number): void }).fill(fill); if (old) a.set(old as never); return a; };
    const c = this.cols;
    this.cols = {
      alive: grow(c?.alive, Uint8Array), country: grow(c?.country, Uint16Array), industry: grow(c?.industry, Uint16Array),
      employees: grow(c?.employees, Int32Array, -1), founded: grow(c?.founded, Int16Array), revMin: grow(c?.revMin, Float32Array, -1), revMax: grow(c?.revMax, Float32Array, -1),
      domainHash: grow(c?.domainHash, Uint32Array), hasParent: grow(c?.hasParent, Uint8Array), graph: grow(c?.graph, Float32Array), stale: grow(c?.stale, Uint8Array),
    };
    this.size = size;
  }

  private setCols(id: number, d: { country: string; industry: string; employees: number; founded: number; revMin: number; revMax: number; domain: string; parentOid: string; graphScore: number; tech: string[]; staffCountries: string[] }) {
    this.alloc(id + 1);
    const c = this.cols;
    if (!c.alive[id]) this.aliveCount++;
    c.alive[id] = 1;
    c.country[id] = this.countries.code(d.country);
    c.industry[id] = this.industries.code(d.industry.toLowerCase());
    c.employees[id] = d.employees;
    c.founded[id] = d.founded;
    c.revMin[id] = d.revMin; c.revMax[id] = d.revMax;
    c.domainHash[id] = d.domain ? hash32(d.domain) : 0;
    c.hasParent[id] = d.parentOid ? 1 : 0;
    c.graph[id] = d.graphScore;
    this.tech.set(id, d.tech.map((t) => this.techDict.code(t.toLowerCase())));
    this.staff.set(id, d.staffCountries.map((s) => this.staffDict.code(s)));
    if (id > this.maxId) this.maxId = id;
  }

  private loadColumns() {
    const max = (this.db.prepare("SELECT max(id) m FROM company").get() as { m: number | null }).m || 0;
    this.alloc(max + 1);
    const it = this.db.prepare("SELECT id, country, industry, employees, founded, rev_min, rev_max, domain, parent_oid, graph, tech, staff FROM company").iterate() as Iterable<Record<string, unknown>>;
    for (const r of it) {
      this.setCols(Number(r.id), {
        country: String(r.country || ""), industry: String(r.industry || ""), employees: Number(r.employees ?? -1), founded: Number(r.founded || 0),
        revMin: Number(r.rev_min ?? -1), revMax: Number(r.rev_max ?? -1), domain: String(r.domain || ""), parentOid: String(r.parent_oid || ""), graphScore: Number(r.graph || 0),
        tech: r.tech ? String(r.tech).split("|") : [], staffCountries: r.staff ? String(r.staff).split("|") : [],
      });
    }
  }

  private openMain() {
    this.main = null;
    if (!fs.existsSync(this.mainPath)) return;
    const idx = this.newIndex();
    if ((process.env.SEARCH_VECTOR_MODE || "view") === "memory") idx.load(this.mainPath); else idx.view(this.mainPath);
    this.main = idx;
    if ((process.env.SEARCH_PREWARM || "on") !== "off") this.prewarm(this.mainPath);
  }

  private prewarm(file: string) {
    const fd = fs.openSync(file, "r");
    const buf = Buffer.allocUnsafe(8 << 20);
    try { let pos = 0; for (;;) { const n = fs.readSync(fd, buf, 0, buf.length, pos); if (!n) break; pos += n; } } finally { fs.closeSync(fd); }
  }

  private loadDelta() {
    if (this.meta("deferred") === "1") return;
    const seq = Number(this.meta("main_vseq") || 0);
    const rows = this.db.prepare("SELECT id FROM company WHERE vseq > ?").all(seq) as Array<{ id: number }>;
    const tombs = this.db.prepare("SELECT id FROM tomb").all() as Array<{ id: number }>;
    for (const t of tombs) this.cols.stale[t.id] = 1;
    if (!rows.length) return;
    const buf = new Int8Array(this.dim), f = new Float32Array(this.dim);
    for (const r of rows) {
      this.cols.stale[r.id] = 1;
      fs.readSync(this.vfd, buf, 0, this.dim, r.id * this.dim);
      for (let i = 0; i < this.dim; i++) f[i] = buf[i] / 127;
      this.delta.add(BigInt(r.id), f);
      this.deltaCount++;
    }
  }

  private writeVector(id: number, v: Float32Array) {
    const q = new Int8Array(this.dim);
    let max = 0;
    for (let i = 0; i < this.dim; i++) max = Math.max(max, Math.abs(v[i]));
    const scale = max > 0 ? 127 / max : 0;
    for (let i = 0; i < this.dim; i++) q[i] = Math.round(v[i] * scale);
    fs.writeSync(this.vfd, q, 0, this.dim, id * this.dim);
  }

  upsert(docs: Array<{ doc: IndexDoc; vec: Float32Array | null }>, defer = false) {
    if (!docs.length) return;
    if (defer && this.meta("deferred") !== "1") this.setMeta("deferred", "1");
    this.maskCache.clear();
    const seq = Number(this.meta("vseq") || 0) + 1;
    this.db.exec("BEGIN");
    try {
      for (const { doc: d, vec } of docs) {
        const prev = this.st.byOid.get(d.oid) as { id: number } | undefined;
        const vals = [d.name, d.nameNorm, d.domain, d.linkedinUrl, d.industry, JSON.stringify(d.categories), d.country, d.city, d.staffCountries.join("|"), d.employees, d.founded, d.revMin, d.revMax, d.type, d.tech.join("|"), JSON.stringify(d.keywords.slice(0, 40)), d.parentOid, d.parentName, d.familyOid, d.childCount, d.graphScore, d.seenAt, vec ? seq : 0];
        let id: number;
        if (prev) {
          id = prev.id;
          this.st.upd.run(...(vals as never[]), id);
          this.st.ftsDel.run(id); this.st.triDel.run(id);
        } else {
          id = Number(this.st.ins.run(d.oid, ...(vals as never[])).lastInsertRowid);
        }
        this.st.ftsIns.run(id, d.name, d.keywords.join(" · "), d.specialties, d.siteText, d.about);
        if (d.nameNorm) this.st.triIns.run(id, d.nameNorm);
        this.setCols(id, d);
        if (vec) {
          this.writeVector(id, vec);
          this.cols.stale[id] = 1;
          if (this.delta.contains(BigInt(id))) { this.delta.remove(BigInt(id)); this.deltaCount--; }
          if (!defer) { this.delta.add(BigInt(id), vec); this.deltaCount++; }
        }
      }
      this.setMeta("vseq", String(seq));
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  remove(oids: string[]) {
    if (!oids.length) return;
    this.maskCache.clear();
    this.db.exec("BEGIN");
    try {
      for (const oid of oids) {
        const prev = this.st.byOid.get(oid) as { id: number } | undefined;
        if (!prev) continue;
        const id = prev.id;
        this.st.del.run(id); this.st.ftsDel.run(id); this.st.triDel.run(id); this.st.tomb.run(id);
        if (this.cols.alive[id]) this.aliveCount--;
        this.cols.alive[id] = 0; this.cols.stale[id] = 1;
        if (this.delta.contains(BigInt(id))) { this.delta.remove(BigInt(id)); this.deltaCount--; }
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  compact(): { vectors: number; ms: number } {
    const t0 = Date.now();
    const seq = Number(this.meta("vseq") || 0);
    const idx = this.newIndex();
    const rows = this.db.prepare("SELECT id FROM company WHERE vseq > 0 ORDER BY id").all() as Array<{ id: number }>;
    if (rows.length) {
      const B = 4096;
      const keys = new BigUint64Array(B), vecs = new Float32Array(B * this.dim), buf = new Int8Array(this.dim);
      let k = 0;
      const flush = () => { if (k) idx.add(keys.subarray(0, k), vecs.subarray(0, k * this.dim)); k = 0; };
      for (const r of rows) {
        fs.readSync(this.vfd, buf, 0, this.dim, r.id * this.dim);
        for (let i = 0; i < this.dim; i++) vecs[k * this.dim + i] = buf[i] / 127;
        keys[k++] = BigInt(r.id);
        if (k === B) flush();
      }
      flush();
    }
    const tmp = `${this.mainPath}.tmp`;
    idx.save(tmp);
    this.main = null;
    fs.renameSync(tmp, this.mainPath);
    this.openMain();
    this.delta = this.newIndex();
    this.deltaCount = 0;
    this.cols.stale.fill(0);
    this.db.exec("DELETE FROM tomb");
    this.setMeta("main_vseq", String(seq));
    this.setMeta("deferred", "0");
    return { vectors: rows.length, ms: Date.now() - t0 };
  }

  get deltaSize() { return this.meta("deferred") === "1" ? Number.MAX_SAFE_INTEGER : this.deltaCount; }

  private buildMask(f: Filters): { mask: Uint8Array; count: number } | null {
    const key = JSON.stringify(f);
    const hit = this.maskCache.get(key);
    if (hit) return hit;
    const c = this.cols;
    const codes = (d: Dict, list: string[] | undefined, lower = false) => (list || []).map((x) => d.find(lower ? x.toLowerCase() : x)).filter((x) => x >= 0);
    const ctry = f.countries?.length ? new Set(codes(this.countries, f.countries)) : null;
    const ind = f.industries?.length ? new Set(codes(this.industries, f.industries, true)) : null;
    const staffC = f.staffCountries?.length ? codes(this.staffDict, f.staffCountries) : null;
    const techAll = f.techAll?.length ? f.techAll.map((t) => this.techDict.find(t.toLowerCase())) : null;
    const techAny = f.techAny?.length ? codes(this.techDict, f.techAny, true) : null;
    const excl = f.excludeDomains?.length ? new Set(f.excludeDomains.map((d) => hash32(d.toLowerCase()))) : null;
    const none = (ctry && !ctry.size) || (ind && !ind.size) || (staffC && !staffC.length) || (techAll && techAll.some((x) => x < 0)) || (techAny && !techAny.length);
    const mask = new Uint8Array(this.maxId + 1);
    let count = 0;
    if (!none) {
      const eMin = f.empMin ?? null, eMax = f.empMax ?? null, rMin = f.revMin ?? null, rMax = f.revMax ?? null, yMin = f.foundedMin ?? null, yMax = f.foundedMax ?? null;
      for (let id = 1; id <= this.maxId; id++) {
        if (!c.alive[id]) continue;
        if (ctry && !ctry.has(c.country[id])) continue;
        if (ind && !ind.has(c.industry[id])) continue;
        const e = c.employees[id];
        if (eMin !== null && (e < 0 || e < eMin)) continue;
        if (eMax !== null && (e < 0 || e > eMax)) continue;
        if (rMin !== null && (c.revMax[id] < 0 || c.revMax[id] < rMin)) continue;
        if (rMax !== null && (c.revMin[id] < 0 || c.revMin[id] > rMax)) continue;
        if (yMin !== null && (!c.founded[id] || c.founded[id] < yMin)) continue;
        if (yMax !== null && (!c.founded[id] || c.founded[id] > yMax)) continue;
        if (f.hideSubsidiaries && c.hasParent[id]) continue;
        if (excl && excl.has(c.domainHash[id])) continue;
        if (techAll) { let okAll = true; for (const t of techAll) if (!this.tech.has(id, t)) { okAll = false; break; } if (!okAll) continue; }
        if (techAny) { let any = false; for (const t of techAny) if (this.tech.has(id, t)) { any = true; break; } if (!any) continue; }
        if (staffC) { let any = false; for (const s of staffC) if (this.staff.has(id, s)) { any = true; break; } if (!any) continue; }
        mask[id] = 1; count++;
      }
    }
    const out = { mask, count };
    if (this.maskCache.size > 16) this.maskCache.delete(this.maskCache.keys().next().value as string);
    this.maskCache.set(key, out);
    return out;
  }

  static hasFilters(f?: Filters): boolean {
    if (!f) return false;
    return !!(f.countries?.length || f.staffCountries?.length || f.industries?.length || f.techAll?.length || f.techAny?.length || f.excludeDomains?.length || f.hideSubsidiaries
      || f.empMin != null || f.empMax != null || f.revMin != null || f.revMax != null || f.foundedMin != null || f.foundedMax != null);
  }

  count(f?: Filters): number {
    if (!Shard.hasFilters(f)) return this.aliveCount;
    return this.buildMask(f!)!.count;
  }

  keyword(terms: string[], f: Filters | undefined, k: number): ShardCandidate[] {
    const q = ftsQuery(terms);
    if (!q) return [];
    if (!Shard.hasFilters(f)) return (this.st.kw.all(q, k) as Array<{ id: number; s: number }>).map((r) => ({ id: r.id, shard: this.n, s: r.s }));
    const m = this.buildMask(f!)!;
    if (!m.count) return [];
    const sel = m.count / Math.max(1, this.aliveCount);
    if (sel >= 0.02) {
      const want = Math.min(50_000, Math.ceil((k * 2) / sel));
      const out: ShardCandidate[] = [];
      const rows = this.st.kw.all(q, want) as Array<{ id: number; s: number }>;
      for (const r of rows) { if (m.mask[r.id]) { out.push({ id: r.id, shard: this.n, s: r.s }); if (out.length >= k) return out; } }
      if (rows.length < want) return out;
    }
    this.mask = m.mask;
    try { return (this.st.kwOk.all(q, k) as Array<{ id: number; s: number }>).map((r) => ({ id: r.id, shard: this.n, s: r.s })); } finally { this.mask = null; }
  }

  private annSearch(idx: Index | null, q: Float32Array, k: number) {
    if (!idx || idx.size() === 0 || k <= 0) return { keys: new BigUint64Array(0), distances: new Float32Array(0) };
    const r = idx.search(q, Math.min(k, idx.size()), 0) as unknown as { keys: BigUint64Array; distances: Float32Array };
    return r;
  }

  vector(q: Float32Array, f: Filters | undefined, k: number): ShardCandidate[] {
    const filtered = Shard.hasFilters(f);
    const m = filtered ? this.buildMask(f!)! : null;
    if (m && !m.count) return [];
    if (m && m.count <= EXACT_MAX) {
      const qi = q;
      const buf = new Int8Array(this.dim);
      const out: ShardCandidate[] = [];
      for (let id = 1; id <= this.maxId; id++) {
        if (!m.mask[id]) continue;
        fs.readSync(this.vfd, buf, 0, this.dim, id * this.dim);
        let s = 0, n = 0;
        for (let i = 0; i < this.dim; i++) { s += qi[i] * buf[i]; n += buf[i] * buf[i]; }
        if (n > 0) out.push({ id, shard: this.n, s: s / Math.sqrt(n) });
      }
      return out.sort((a, b) => b.s - a.s).slice(0, k);
    }
    const sel = m ? m.count / Math.max(1, this.aliveCount) : 1;
    const want = Math.min(6000, Math.ceil((k * 1.5) / sel));
    const seen = new Map<number, number>();
    const take = (r: { keys: BigUint64Array; distances: Float32Array }, isMain: boolean) => {
      for (let i = 0; i < r.keys.length; i++) {
        const id = Number(r.keys[i]);
        if (isMain && this.cols.stale[id]) continue;
        if (!this.cols.alive[id]) continue;
        if (m && !m.mask[id]) continue;
        const s = 1 - r.distances[i];
        if (!seen.has(id) || (seen.get(id) as number) < s) seen.set(id, s);
      }
    };
    take(this.annSearch(this.main, q, want), true);
    take(this.annSearch(this.delta, q, Math.min(want, this.deltaCount)), false);
    return [...seen].map(([id, s]) => ({ id, shard: this.n, s })).sort((a, b) => b.s - a.s).slice(0, k);
  }

  fuzzy(query: string, k: number): Array<{ id: number; shard: number; d: number; employees: number }> {
    const n = normName(query);
    if (n.length < 2) return [];
    const cand = new Map<number, { nm: string; e: number }>();
    const grams = trigrams(n).map((g) => `"${g.replace(/"/g, "")}"`);
    if (grams.length) for (const r of this.st.tri.all(grams.join(" OR ")) as Array<{ id: number }>) {
      const x = this.st.nameOf.get(r.id) as { name_norm: string; employees: number } | undefined;
      if (x) cand.set(r.id, { nm: x.name_norm, e: x.employees });
    }
    const p2 = n.slice(0, 2);
    for (const r of this.st.near.all(p2, `${p2}￿`, Math.max(1, n.length - 2), n.length + 2) as Array<{ id: number; name_norm: string; employees: number }>) cand.set(r.id, { nm: r.name_norm, e: r.employees });
    const cap = n.length <= 4 ? 1 : n.length <= 8 ? 2 : 3;
    const qWords = n.split(" ").length;
    const out: Array<{ id: number; shard: number; d: number; employees: number }> = [];
    for (const [id, x] of cand) {
      const words = x.nm.split(" ");
      const lead = words.slice(0, qWords).join(" ");
      const dw = x.nm.startsWith(n) ? 0 : Math.min(levenshtein(n, x.nm, cap + 2), levenshtein(n, lead, cap + 2) + (words.length > qWords ? 0.25 : 0), levenshtein(n, x.nm.slice(0, n.length), cap + 2) + 0.5);
      if (dw <= cap) out.push({ id, shard: this.n, d: dw, employees: x.e });
    }
    return out.sort((a, b) => a.d - b.d || b.employees - a.employees).slice(0, k);
  }

  suggest(prefix: string, k: number): Array<{ id: number; shard: number; d: number; employees: number }> {
    const p = normName(prefix);
    if (!p) return [];
    return (this.st.prefix.all(p, `${p}￿`) as Array<{ id: number; name_norm: string; employees: number }>)
      .sort((a, b) => b.employees - a.employees).slice(0, k).map((r) => ({ id: r.id, shard: this.n, d: 0, employees: r.employees }));
  }

  graph(ids: number[]): number[] { return ids.map((id) => this.cols.graph[id] || 0); }
  employees(ids: number[]): number[] { return ids.map((id) => this.cols.employees[id]); }

  browse(f: Filters | undefined, k: number): Array<{ id: number; shard: number; e: number }> {
    const m = Shard.hasFilters(f) ? this.buildMask(f!)!.mask : null;
    const heap: Array<[number, number]> = [];
    const e = this.cols.employees;
    const up = (i: number) => { while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const down = (i: number) => { for (;;) { const l = 2 * i + 1, r = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } };
    for (let id = 1; id <= this.maxId; id++) {
      if (!this.cols.alive[id] || (m && !m[id])) continue;
      const v = e[id];
      if (heap.length < k) { heap.push([v, id]); up(heap.length - 1); }
      else if (v > heap[0][0]) { heap[0] = [v, id]; down(0); }
    }
    return heap.sort((a, b) => b[0] - a[0]).map(([v, id]) => ({ id, shard: this.n, e: v }));
  }

  hydrate(ids: number[]): Array<CompanyHit & { id: number; shard: number; graph: number }> {
    const out: Array<CompanyHit & { id: number; shard: number; graph: number }> = [];
    for (const id of ids) {
      const r = this.st.row.get(id) as Row | undefined;
      if (!r) continue;
      out.push({
        id: r.id, shard: this.n, oid: r.oid, name: r.name, domain: r.domain, linkedinUrl: r.linkedin, industry: r.industry, country: r.country, city: r.city,
        employees: r.employees >= 0 ? r.employees : null, founded: r.founded || null, tech: r.tech ? r.tech.split("|") : [],
        keywords: (() => { try { return JSON.parse(r.keywords || "[]") as string[]; } catch { return []; } })(), parentName: r.parent_name || "", score: 0, why: [], graph: r.graph || 0,
      });
    }
    return out;
  }

  techVocab(): string[] {
    const counts = new Map<string, number>();
    for (const r of this.db.prepare("SELECT tech FROM company WHERE tech <> '' LIMIT 200000").iterate() as Iterable<{ tech: string }>) {
      for (const t of r.tech.split("|")) counts.set(t, (counts.get(t) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  }

  stats(): ShardStats {
    const sz = (f: string) => { try { return fs.statSync(path.join(this.dir, f)).size; } catch { return 0; } };
    return { shard: this.n, companies: this.aliveCount, vectors: (this.main?.size() || 0) + this.deltaCount, delta: this.deltaCount, maxId: this.maxId, dbBytes: sz(`shard-${this.n}.db`) + sz(`shard-${this.n}.db-wal`), vecBytes: sz(`shard-${this.n}.usearch`) + sz(`shard-${this.n}.i8`) };
  }

  checkpoint() { this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); }
  optimize() { this.db.exec("INSERT INTO fts(fts) VALUES('optimize'); INSERT INTO name_tri(name_tri) VALUES('optimize'); PRAGMA optimize;"); }
  close() { this.db.close(); fs.closeSync(this.vfd); }
}
