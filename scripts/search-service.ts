import http from "node:http";
import path from "node:path";
import { isMainThread, workerData } from "node:worker_threads";
import { runShardWorker } from "@/lib/search/engine/worker";
import { Cluster } from "@/lib/search/engine/cluster";
import { embedderFromEnv } from "@/lib/search/engine/embed";
import { parseQuery, type ParsedQuery } from "@/lib/search/engine/parse";
import { PeopleStore } from "@/lib/search/engine/people";
import { Sync } from "@/lib/search/engine/sync";
import type { Filters, SearchRequest } from "@/lib/search/engine/types";

if (!isMainThread && (workerData as { role?: string })?.role === "shard") {
  runShardWorker();
} else if (isMainThread) {
  void main();
}

function mergeFilters(parsed: Filters, explicit?: Filters): Filters {
  const out: Filters = { ...parsed };
  for (const [k, v] of Object.entries(explicit || {})) {
    if (v === undefined || v === null || (Array.isArray(v) && !v.length)) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > 2_000_000) throw new Error("Request too large"); chunks.push(c as Buffer); }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function main() {
  const dir = path.resolve(process.env.SEARCH_DATA_DIR || "./search-data");
  const shards = Math.max(1, Number(process.env.SEARCH_SHARDS || 8));
  const embedder = embedderFromEnv();
  const t0 = Date.now();
  const cluster = await Cluster.open({ dir, shards, workers: Number(process.env.SEARCH_WORKERS || 0) || undefined, embedder, entry: process.argv[1], execArgv: process.execArgv });
  const people = new PeopleStore(dir);
  const sync = new Sync(cluster, people);
  console.log(`[search] ${shards} shards opened in ${Date.now() - t0} ms (${dir}, embedder ${embedder.name})`);
  if ((process.env.SEARCH_SYNC || "on") !== "off") sync.start().catch((e) => console.error("[search-sync] start failed", e instanceof Error ? e.message : e));

  const token = (process.env.SEARCH_TOKEN || process.env.HARVIN_SEARCH_TOKEN || "").trim();
  const send = (res: http.ServerResponse, code: number, body: unknown) => {
    const s = JSON.stringify(body);
    res.writeHead(code, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(s) });
    res.end(s);
  };

  const search = async (b: SearchRequest) => {
    const started = Date.now();
    const limit = Math.max(1, Math.min(200, Number(b.limit) || 25));
    const offset = Math.max(0, Math.min(5000, Number(b.offset) || 0));
    let parsed: ParsedQuery | null = null;
    let text = (b.text || []).map(String).filter(Boolean);
    let semantic = String(b.semantic || "");
    let filters: Filters = b.filters || {};
    let peopleReq = b.people || null;
    if (b.q && b.parse !== false) {
      parsed = parseQuery(String(b.q), await cluster.techVocab());
      text = text.length ? text : parsed.text;
      semantic = semantic || parsed.semantic;
      filters = mergeFilters(parsed.filters, b.filters);
      peopleReq = peopleReq || parsed.people;
    } else if (b.q) {
      text = text.length ? text : [String(b.q)];
      semantic = semantic || String(b.q);
    }
    let seed: Awaited<ReturnType<typeof cluster.names>>[number] | null = null;
    if (parsed?.lookalike) {
      seed = (await cluster.names(parsed.lookalike, 1, "fuzzy"))[0] || null;
      if (seed) {
        semantic = [semantic, seed.industry, seed.keywords.slice(0, 15).join(", ")].filter(Boolean).join(". ");
        filters = { ...filters, excludeDomains: [...(filters.excludeDomains || []), seed.domain].filter(Boolean) };
        if (!text.length) text = seed.keywords.slice(0, 6);
      } else {
        parsed.ignored.push(`Couldn't find a company called "${parsed.lookalike}" to compare with`);
      }
    }
    const [result, nameMatches] = await Promise.all([
      cluster.search({ text, semantic, filters, limit, offset }),
      parsed?.nameLike && offset === 0 ? cluster.names(String(b.q), 5) : Promise.resolve([]),
    ]);
    const peopleOut = peopleReq ? people.forCompanies(result.companies.map((c) => c.domain), peopleReq) : null;
    return { parsed, filters, text, semantic, ...result, nameMatches, lookalikeOf: seed, people: peopleOut, tookMs: { ...result.tookMs, total: Date.now() - started } };
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://x");
    try {
      if (url.pathname === "/health") return send(res, 200, { ok: true });
      if (token && req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { error: "Unauthorized" });
      if (req.method === "GET" && url.pathname === "/status") {
        const stats = await cluster.stats();
        return send(res, 200, {
          embedder: embedder.name, shards, sync: sync.status(), people: { ...sync.peopleStatus, rows: people.count() },
          totals: stats.reduce((a, s) => ({ companies: a.companies + s.companies, vectors: a.vectors + s.vectors, delta: a.delta + s.delta, diskBytes: a.diskBytes + s.dbBytes + s.vecBytes }), { companies: 0, vectors: 0, delta: 0, diskBytes: 0 }),
          shardStats: stats, rssBytes: process.memoryUsage().rss,
        });
      }
      if (req.method === "GET" && url.pathname === "/suggest") {
        const q = url.searchParams.get("q") || "";
        const mode = url.searchParams.get("mode") === "fuzzy" ? "fuzzy" : "suggest";
        const t = Date.now();
        let hits = await cluster.names(q, Math.min(20, Number(url.searchParams.get("k")) || 8), mode);
        if (!hits.length && mode === "suggest") hits = await cluster.names(q, 8, "fuzzy");
        return send(res, 200, { hits, tookMs: Date.now() - t });
      }
      if (req.method === "POST" && url.pathname === "/parse") {
        const b = await readBody(req);
        return send(res, 200, parseQuery(String(b.q || ""), await cluster.techVocab()));
      }
      if (req.method === "POST" && url.pathname === "/search") return send(res, 200, await search(await readBody(req) as SearchRequest));
      if (req.method === "POST" && url.pathname === "/admin/sync") {
        const b = await readBody(req);
        const a = String(b.action || "");
        if (a === "full") await sync.startFull(String(b.actor || "admin"));
        else if (a === "pause") await sync.pause();
        else if (a === "resume") await sync.resume();
        else return send(res, 400, { error: "Unknown action" });
        return send(res, 200, { ok: true, sync: sync.status() });
      }
      if (req.method === "POST" && url.pathname === "/admin/compact") return send(res, 200, { compacted: await cluster.compact(0) });
      if (req.method === "POST" && url.pathname === "/admin/upsert") {
        const b = await readBody(req);
        const docs = Array.isArray(b.docs) ? b.docs : [];
        const { toIndexDoc } = await import("@/lib/search/engine/doc");
        await cluster.upsert(docs.map((d) => toIndexDoc(d as never)));
        return send(res, 200, { ok: true, count: docs.length });
      }
      return send(res, 404, { error: "Not found" });
    } catch (e) {
      console.error("[search]", e instanceof Error ? e.stack : e);
      return send(res, 500, { error: e instanceof Error ? e.message : "Search failed" });
    }
  });

  const port = Number(process.env.SEARCH_PORT || 8790);
  const host = process.env.SEARCH_HOST || "127.0.0.1";
  server.listen(port, host, () => console.log(`[search] listening on http://${host}:${port}`));
  const stop = async () => { server.close(); await sync.stop(); await cluster.close(); people.close(); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
