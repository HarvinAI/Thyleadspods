import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getRedis } from "@/lib/redis";

const FRESH_MS = 180_000;
const KEEP_S = 6 * 60 * 60;
const LOCK_MS = 90_000;
const MAX_BYTES = 3_000_000;
const WARM_SKIP_MS = 10 * 60_000;
const SKIP = new Set(["fresh", "_", "format", "partial"]);

type Stored = { at: number; body: string; type: string };

const verKey = (companyId: string) => `dbresp:v:${companyId}`;

export function responseKey(companyId: string, ver: string, sp: URLSearchParams): string {
  const parts = Array.from(sp.entries()).filter(([k]) => !SKIP.has(k)).map(([k, v]) => `${k}=${k === "actor" ? v.toLowerCase() : v}`).sort();
  return `dbresp:${companyId}:${ver}:${createHash("sha1").update(parts.join("&")).digest("hex")}`;
}

export function cacheable(sp: URLSearchParams): boolean {
  return sp.get("fresh") !== "1" && !sp.has("format") && sp.get("view") !== "warm" && sp.get("view") !== "activity";
}

export async function bumpResponses(companyId: string): Promise<void> {
  if (!companyId) return;
  await getRedis()?.incr(verKey(companyId)).catch(() => undefined);
}

async function store(key: string, res: NextResponse): Promise<void> {
  const r = getRedis();
  if (!r || res.status !== 200) return;
  const type = res.headers.get("content-type") || "";
  if (!type.includes("application/json")) return;
  const body = await res.clone().text();
  if (body.length > MAX_BYTES) return;
  const at = res.headers.get("X-Stale") === "1" ? Date.now() - FRESH_MS : Date.now();
  await r.set(key, JSON.stringify({ at, body, type } satisfies Stored), "EX", KEEP_S).catch(() => undefined);
}

function replay(s: Stored, stale: boolean): NextResponse {
  const res = new NextResponse(s.body, { status: 200, headers: { "Content-Type": s.type, "X-Cache": stale ? "stale" : "hit" } });
  if (stale) res.headers.set("X-Stale", "1");
  return res;
}

export async function sharedResponse(companyId: string, sp: URLSearchParams, compute: () => Promise<NextResponse>, opts: { freshMs?: number; maxStaleMs?: number; scope?: string } = {}): Promise<NextResponse> {
  const r = getRedis();
  if (!r || !companyId || !cacheable(sp)) return compute();
  const ver = (await r.get(verKey(companyId)).catch(() => null)) || "0";
  const fresh = opts.freshMs ?? FRESH_MS;
  const keySp = opts.scope ? new URLSearchParams([...sp.entries(), ["__scope", opts.scope]]) : sp;
  const key = responseKey(companyId, ver, keySp);
  const raw = await r.get(key).catch(() => null);
  const hit = raw ? (() => { try { return JSON.parse(raw) as Stored; } catch { return null; } })() : null;
  if (hit && Date.now() - hit.at < fresh) return replay(hit, false);
  if (hit && Date.now() - hit.at < (opts.maxStaleMs ?? Infinity)) {
    const got = await r.set(`${key}:lock`, "1", "PX", LOCK_MS, "NX").catch(() => null);
    if (got === "OK") void compute().then((res) => store(key, res)).catch(() => undefined).finally(() => { void r.del(`${key}:lock`).catch(() => undefined); });
    return replay(hit, true);
  }
  const res = await compute();
  await store(key, res);
  return res;
}

export async function refreshResponse(companyId: string, sp: URLSearchParams, compute: () => Promise<NextResponse>): Promise<void> {
  const r = getRedis();
  if (!r || !companyId) return;
  const ver = (await r.get(verKey(companyId)).catch(() => null)) || "0";
  const key = responseKey(companyId, ver, sp);
  const raw = await r.get(key).catch(() => null);
  const prev = raw ? (() => { try { return JSON.parse(raw) as Stored; } catch { return null; } })() : null;
  if (prev && Date.now() - prev.at < WARM_SKIP_MS) return;
  const got = await r.set(`${key}:lock`, "1", "PX", LOCK_MS, "NX").catch(() => null);
  if (got !== "OK") return;
  try { await store(key, await compute()); } finally { await r.del(`${key}:lock`).catch(() => undefined); }
}
