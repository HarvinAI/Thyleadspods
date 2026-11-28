import mongoose, { Schema, type Query, type Model } from "mongoose";
import { BSON } from "mongodb";

type Item = Record<string, unknown>;
type Ext = { gen: number; n: number };
type Doc = Record<string, unknown> & { projectId?: string; ext?: Record<string, Ext> };
type UpdateDoc = Record<string, unknown>;

const CHUNK_BYTES = 6 * 1024 * 1024;
const WRITES_FROM = Date.parse(process.env.SHEET_CHUNKS_FROM || "2026-11-28T04:30:00Z");
const OPS = ["$set", "$unset", "$push", "$pull", "$pullAll", "$addToSet", "$pop", "$inc", "$rename", "$min", "$max", "$mul", "$currentDate"];

const ChunkSchema = new Schema({
  kind: { type: String, required: true },
  projectId: { type: String, required: true },
  field: { type: String, required: true },
  gen: { type: Number, required: true },
  seq: { type: Number, required: true },
  items: { type: [Schema.Types.Mixed], default: [] },
}, { minimize: false, versionKey: false });
ChunkSchema.index({ kind: 1, projectId: 1, field: 1, gen: 1, seq: 1 });

const chunkName = "SheetChunk";
if (mongoose.models[chunkName]) delete mongoose.models[chunkName];
export const SheetChunk = mongoose.model(chunkName, ChunkSchema);

const chunks = () => SheetChunk.collection;

let lastGen = 0;
function newGen(): number {
  lastGen = Math.max(Date.now() * 1000, lastGen + 1);
  return lastGen;
}

function split(items: Item[]): Item[][] {
  const out: Item[][] = [];
  let cur: Item[] = [];
  let bytes = 0;
  for (const it of items) {
    const b = BSON.calculateObjectSize({ it });
    if (cur.length && bytes + b > CHUNK_BYTES) { out.push(cur); cur = []; bytes = 0; }
    cur.push(it);
    bytes += b;
  }
  if (cur.length) out.push(cur);
  return out;
}

export async function writeItems(kind: string, projectId: string, field: string, items: Item[]): Promise<Ext> {
  const gen = newGen();
  const parts = split(items);
  if (parts.length) await chunks().insertMany(parts.map((p, seq) => ({ kind, projectId, field, gen, seq, items: p })), { ordered: true });
  return { gen, n: items.length };
}

export async function readItems(kind: string, projectId: string, field: string, ext: Ext): Promise<Item[] | null> {
  const docs = await chunks().find({ kind, projectId, field, gen: ext.gen }).sort({ seq: 1 }).toArray();
  const items = docs.flatMap((d) => (d.items as Item[]) || []);
  return items.length === ext.n ? items : null;
}

export async function dropGens(kind: string, projectId: string, field: string, below: number) {
  await chunks().deleteMany({ kind, projectId, field, gen: { $lt: below } });
}

function normProj(q: Query<unknown, unknown>): Record<string, 0 | 1> {
  const out: Record<string, 0 | 1> = {};
  for (const [k0, v] of Object.entries((q.projection() || {}) as Record<string, unknown>)) {
    const k = k0.replace(/^[-+]/, "");
    const on = !(k0.startsWith("-") || v === 0 || v === false || v === "0");
    if (k0.startsWith("+") || (v && typeof v === "object")) continue;
    out[k] = on ? 1 : 0;
  }
  return out;
}

function rootOf(path: string): string {
  return path.split(".")[0];
}

function setPath(target: Item, path: string[], value: unknown) {
  let o: Item = target;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i];
    if (!o[k] || typeof o[k] !== "object") o[k] = {};
    o = o[k] as Item;
  }
  o[path[path.length - 1]] = value;
}

function matches(item: Item, cond: unknown): boolean {
  if (!cond || typeof cond !== "object" || Array.isArray(cond)) return item === cond;
  return Object.entries(cond as Item).every(([k, c]) => {
    const v = item[k];
    if (c && typeof c === "object" && !Array.isArray(c) && !(c instanceof Date)) {
      const ops = c as Item;
      if ("$in" in ops) return (ops.$in as unknown[]).some((x) => x === v);
      if ("$nin" in ops) return !(ops.$nin as unknown[]).some((x) => x === v);
      if ("$eq" in ops) return v === ops.$eq;
      if ("$ne" in ops) return v !== ops.$ne;
      throw new Error(`Unsupported $pull condition on ${k}`);
    }
    return v === c;
  });
}

type Pending = { field: string; prev: number; gen: number }[];

export function attachChunking(schema: Schema, kind: string, fields: string[]) {
  const isExt = (k: string) => fields.includes(rootOf(k));

  async function projectIdsFor(q: Query<unknown, unknown>): Promise<string[]> {
    const filter = q.getFilter() as Item;
    if (typeof filter.projectId === "string") return [filter.projectId];
    const docs = await q.model.collection.find(filter, { projection: { projectId: 1 } }).toArray();
    return docs.map((d) => String(d.projectId || "")).filter(Boolean);
  }

  function wanted(q: Query<unknown, unknown>): Map<string, string[] | null> {
    const proj = normProj(q);
    const keys = Object.keys(proj).filter((k) => k !== "_id");
    const inclusive = keys.some((k) => proj[k] === 1);
    const out = new Map<string, string[] | null>();
    for (const f of fields) {
      if (!keys.length) { out.set(f, null); continue; }
      if (inclusive) {
        if (proj[f] === 1) { out.set(f, null); continue; }
        const subs = keys.filter((k) => k.startsWith(`${f}.`) && proj[k] === 1).map((k) => k.slice(f.length + 1));
        if (subs.length) out.set(f, subs);
      } else if (proj[f] !== 0 && !keys.some((k) => k.startsWith(`${f}.`))) out.set(f, null);
    }
    return out;
  }

  for (const op of ["find", "findOne"] as const) {
    schema.pre(op, function (this: Query<unknown, unknown>) {
      const want = wanted(this);
      if (!want.size) return;
      const proj = normProj(this);
      const keys = Object.keys(proj).filter((k) => k !== "_id");
      const inclusive = keys.some((k) => proj[k] === 1);
      const add: Record<string, 1> = {};
      if (inclusive) {
        add.ext = 1;
        if (!proj.projectId) add.projectId = 1;
      }
      if (Object.keys(add).length) this.select(add);
      (this as unknown as { _chunkWant: Map<string, string[] | null> })._chunkWant = want;
    });
    schema.post(op, async function (this: Query<unknown, unknown>, res: unknown) {
      const want = (this as unknown as { _chunkWant?: Map<string, string[] | null> })._chunkWant;
      if (!want || !res) return;
      const docs = (Array.isArray(res) ? res : [res]) as Doc[];
      for (const d of docs) await hydrate(this.model, d, want);
    });
  }

  async function hydrate(model: Model<unknown>, d: Doc, want: Map<string, string[] | null>) {
    const plain = (typeof (d as { toObject?: unknown }).toObject === "function" ? (d as unknown as { get: (k: string) => unknown }) : null);
    const read = (k: string) => (plain ? plain.get(k) : d[k]) as unknown;
    let ext = read("ext") as Record<string, Ext> | undefined;
    const projectId = String(read("projectId") || "");
    if (!ext || !projectId) return;
    for (const [f, subs] of want) {
      let e = ext?.[f];
      if (!e) continue;
      let items: Item[] | null = null;
      for (let attempt = 0; attempt < 4 && !items; attempt++) {
        items = await readItems(kind, projectId, f, e!);
        if (!items) {
          const fresh = await model.collection.findOne({ projectId }, { projection: { ext: 1 } });
          ext = (fresh?.ext as Record<string, Ext> | undefined) || ext;
          e = ext?.[f];
          if (!e) break;
        }
      }
      if (!items) throw new Error(`Couldn't read the ${f} of ${projectId}. Try again.`);
      const shaped = subs ? items.map((it) => Object.fromEntries(subs.map((s) => [s, it[s]]).filter(([, v]) => v !== undefined))) : items;
      if (plain) {
        const doc = d as unknown as { set: (k: string, v: unknown, o?: unknown) => void; unmarkModified: (k: string) => void };
        doc.set(f, shaped);
        doc.unmarkModified(f);
      } else d[f] = shaped;
    }
  }

  schema.pre("updateMany", function (this: Query<unknown, unknown>) {
    const u = (this.getUpdate() || {}) as UpdateDoc;
    const touched = Object.keys(u).some((op) => (op.startsWith("$") ? Object.keys((u[op] || {}) as Item).some(isExt) : isExt(op)));
    if (touched) throw new Error(`updateMany can't change ${fields.join("/")}; update each project instead.`);
  });

  schema.pre("updateOne", { document: false, query: true }, async function (this: Query<unknown, unknown>) {
    const u = { ...((this.getUpdate() || {}) as UpdateDoc) };
    for (const k of Object.keys(u)) {
      if (!k.startsWith("$")) { u.$set = { ...((u.$set || {}) as Item), [k]: u[k] }; delete u[k]; }
    }
    const touched = new Set<string>();
    for (const op of OPS) for (const k of Object.keys((u[op] || {}) as Item)) if (isExt(k)) touched.add(rootOf(k));
    if (!touched.size) return;

    const filter = { ...(this.getFilter() as Item) };
    let projectId = typeof filter.projectId === "string" ? filter.projectId : "";
    const current = projectId
      ? await this.model.collection.findOne({ projectId }, { projection: { ext: 1, ...Object.fromEntries(Array.from(touched).map((f) => [f, 1])) } })
      : await this.model.collection.findOne(Object.fromEntries(Object.entries(filter).filter(([k]) => !isExt(k))), { projection: { projectId: 1, ext: 1, ...Object.fromEntries(Array.from(touched).map((f) => [f, 1])) } });
    if (!projectId) {
      projectId = String(current?.projectId || "") || String(((u.$set || {}) as Item).projectId || "") || String(((u.$setOnInsert || {}) as Item).projectId || "");
    }
    if (Date.now() < WRITES_FROM && !Array.from(touched).some((f) => (current?.ext as Record<string, Ext> | undefined)?.[f])) return;
    if (!projectId) throw new Error(`Can't store ${Array.from(touched).join("/")} without a projectId.`);

    const pending: Pending = [];
    for (const f of touched) {
      const set = (u.$set || {}) as Item;
      let items: Item[];
      if (Array.isArray(set[f])) items = (set[f] as Item[]).map((x) => ({ ...x }));
      else {
        const e = (current?.ext as Record<string, Ext> | undefined)?.[f];
        const loaded = e ? await readItems(kind, projectId, f, e) : ((current?.[f] as Item[] | undefined) || []);
        if (!loaded) throw new Error(`Couldn't read the ${f} of ${projectId}. Try again.`);
        items = loaded.map((x) => ({ ...x }));
      }
      for (const [k, v] of Object.entries(set)) {
        if (rootOf(k) !== f || k === f) continue;
        const parts = k.split(".");
        let idx: number;
        if (parts[1] === "$") {
          const fk = Object.keys(filter).find((x) => x.startsWith(`${f}.`));
          if (!fk) throw new Error(`Positional update on ${f} needs a ${f}.<key> filter.`);
          const key = fk.slice(f.length + 1);
          idx = items.findIndex((it) => it[key] === filter[fk]);
        } else idx = Number(parts[1]);
        if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) continue;
        if (parts.length === 2) items[idx] = v as Item;
        else setPath(items[idx], parts.slice(2), v);
      }
      const pull = (u.$pull || {}) as Item;
      if (pull[f] !== undefined) items = items.filter((it) => !matches(it, pull[f]));
      const push = (u.$push || {}) as Item;
      if (push[f] !== undefined) {
        const p = push[f] as Item;
        items.push(...((p && typeof p === "object" && "$each" in p ? p.$each : [p]) as Item[]));
      }
      for (const op of OPS) {
        if (op === "$set" || op === "$pull" || op === "$push") continue;
        if (Object.keys((u[op] || {}) as Item).some((k) => rootOf(k) === f)) throw new Error(`${op} on ${f} isn't supported.`);
      }
      const prev = ((current?.ext as Record<string, Ext> | undefined)?.[f]?.gen) || 0;
      const ext = await writeItems(kind, projectId, f, items);
      pending.push({ field: f, prev, gen: ext.gen });
      for (const op of OPS) {
        const o = u[op] as Item | undefined;
        if (!o) continue;
        for (const k of Object.keys(o)) if (rootOf(k) === f) delete o[k];
        if (!Object.keys(o).length) delete u[op];
      }
      u.$set = { ...((u.$set || {}) as Item), [f]: [], [`ext.${f}`]: ext };
      const soi = u.$setOnInsert as Item | undefined;
      if (soi) { delete soi[f]; if (!Object.keys(soi).length) delete u.$setOnInsert; }
    }
    for (const k of Object.keys(filter)) if (isExt(k)) delete filter[k];
    this.setQuery(filter);
    this.setUpdate(u);
    (this as unknown as { _chunkPending: Pending; _chunkProject: string })._chunkPending = pending;
    (this as unknown as { _chunkProject: string })._chunkProject = projectId;
  });

  schema.post("updateOne", { document: false, query: true }, async function (this: Query<unknown, unknown>, raw: unknown) {
    const res = raw as { matchedCount?: number; upsertedCount?: number } | null;
    const self = this as unknown as { _chunkPending?: Pending; _chunkProject?: string };
    if (!self._chunkPending?.length || !self._chunkProject) return;
    const hit = (res?.matchedCount || 0) + (res?.upsertedCount || 0) > 0;
    for (const p of self._chunkPending) {
      if (!hit) { await chunks().deleteMany({ kind, projectId: self._chunkProject, field: p.field, gen: p.gen }); continue; }
      if (p.prev) await dropGens(kind, self._chunkProject, p.field, p.prev).catch(() => undefined);
    }
  });

  for (const op of ["deleteOne", "deleteMany"] as const) {
    schema.pre(op, { document: false, query: true }, async function (this: Query<unknown, unknown>) {
      (this as unknown as { _chunkDel: string[] })._chunkDel = await projectIdsFor(this);
    });
    schema.post(op, { document: false, query: true }, async function (this: Query<unknown, unknown>) {
      const ids = (this as unknown as { _chunkDel?: string[] })._chunkDel || [];
      if (!ids.length) return;
      const left = await this.model.collection.find({ projectId: { $in: ids } }, { projection: { projectId: 1 } }).toArray();
      const gone = ids.filter((id) => !left.some((d) => d.projectId === id));
      if (gone.length) await chunks().deleteMany({ kind, projectId: { $in: gone } });
    });
  }

  schema.pre("save", function (this: { isModified: (p: string) => boolean }) {
    for (const f of fields) if (this.isModified(f) && Array.isArray((this as unknown as Item)[f]) && ((this as unknown as Item)[f] as unknown[]).length) {
      throw new Error(`Save ${f} with updateOne, not create/save.`);
    }
  });
}
