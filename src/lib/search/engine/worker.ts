import { parentPort, workerData } from "node:worker_threads";
import { Shard } from "@/lib/search/engine/shard";

type Msg = { id: number; op: string; shard?: number; args?: unknown[] };

export function runShardWorker() {
  const { dir, shards, dim } = workerData as { dir: string; shards: number[]; dim: number };
  const own = new Map<number, Shard>();
  for (const n of shards) own.set(n, new Shard(dir, n, dim));
  const port = parentPort!;
  const call = (m: Msg): unknown => {
    if (m.op === "stats") return [...own.values()].map((s) => s.stats());
    if (m.op === "close") { for (const s of own.values()) s.close(); return true; }
    const s = own.get(m.shard as number);
    if (!s) throw new Error(`shard ${m.shard} not on this worker`);
    const a = (m.args || []) as never[];
    switch (m.op) {
      case "upsert": return s.upsert((a[0] as Array<{ doc: never; vec: number[] | null }>).map((x) => ({ doc: x.doc, vec: x.vec ? Float32Array.from(x.vec) : null })), !!a[1]);
      case "remove": return s.remove(a[0]);
      case "keyword": return s.keyword(a[0], a[1], a[2]);
      case "vector": return s.vector(Float32Array.from(a[0] as number[]), a[1], a[2]);
      case "count": return s.count(a[0]);
      case "fuzzy": return s.fuzzy(a[0], a[1]);
      case "suggest": return s.suggest(a[0], a[1]);
      case "browse": return s.browse(a[0], a[1]);
      case "hydrate": return s.hydrate(a[0]);
      case "graph": return s.graph(a[0]);
      case "employees": return s.employees(a[0]);
      case "compact": return s.compact();
      case "deltaSize": return s.deltaSize;
      case "techVocab": return s.techVocab();
      case "meta": return s.meta(a[0]);
      case "setMeta": return s.setMeta(a[0], a[1]);
      case "checkpoint": return s.checkpoint();
      case "optimize": return s.optimize();
      default: throw new Error(`unknown op ${m.op}`);
    }
  };
  port.on("message", (m: Msg) => {
    try { port.postMessage({ id: m.id, ok: true, value: call(m) }); }
    catch (e) { port.postMessage({ id: m.id, ok: false, error: e instanceof Error ? e.message : String(e) }); }
  });
  port.postMessage({ ready: true });
}
