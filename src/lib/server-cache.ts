import { getRedis, deleteByPattern } from "./redis";

type Entry = { value: unknown; expiresAt: number };

const STORE = new Map<string, Entry>();
const INFLIGHT = new Map<string, Promise<unknown>>();

const L1_MAX_MS = 8_000;
const RKEY = (key: string) => `sc:${key}`;

export function getCached<T>(key: string): T | undefined {
  const hit = STORE.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt < Date.now()) {
    STORE.delete(key);
    return undefined;
  }
  return hit.value as T;
}

export function setCached<T>(key: string, value: T, ttlMs: number): void {
  STORE.set(key, { value, expiresAt: Date.now() + Math.min(ttlMs, L1_MAX_MS) });
}

export function invalidateCached(prefix: string): void {
  for (const key of STORE.keys()) {
    if (key.startsWith(prefix)) STORE.delete(key);
  }
  void deleteByPattern(RKEY(`${prefix}*`));
}

async function redisGet<T>(key: string): Promise<T | undefined> {
  const r = getRedis();
  if (!r) return undefined;
  try {
    const raw = await r.get(RKEY(key));
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function redisSet<T>(key: string, value: T, ttlMs: number): void {
  try {
    const r = getRedis();
    if (!r) return;
    r.set(RKEY(key), JSON.stringify(value), "PX", ttlMs).catch(() => {});
  } catch {
  }
}

type SnapEntry<T> = { value: T; computedAt: number };
const SWR_INFLIGHT = new Map<string, Promise<unknown>>();

export async function swr<T>(
  key: string,
  opts: { freshMs: number; snapshotTtlMs: number },
  loader: () => Promise<T>,
): Promise<{ value: T; stale: boolean; computedAt: number }> {
  const now = Date.now();
  const refresh = () => {
    if (SWR_INFLIGHT.has(key)) return;
    const p = (async () => {
      try {
        const value = await loader();
        const entry: SnapEntry<T> = { value, computedAt: Date.now() };
        setCached(key, entry, opts.snapshotTtlMs);
        redisSet(key, entry, opts.snapshotTtlMs);
      } catch {  } finally {
        SWR_INFLIGHT.delete(key);
      }
    })();
    SWR_INFLIGHT.set(key, p);
    return p;
  };

  const stored = getCached<SnapEntry<T>>(key) ?? (await redisGet<SnapEntry<T>>(key));
  if (stored) {
    const stale = now - stored.computedAt > opts.freshMs;
    if (stale) void refresh();
    else setCached(key, stored, opts.snapshotTtlMs);
    return { value: stored.value, stale, computedAt: stored.computedAt };
  }

  const existing = SWR_INFLIGHT.get(key) as Promise<unknown> | undefined;
  if (existing) { await existing; }
  else await refresh();
  const fresh = (getCached<SnapEntry<T>>(key) ?? (await redisGet<SnapEntry<T>>(key)));
  if (fresh) return { value: fresh.value, stale: false, computedAt: fresh.computedAt };
  const value = await loader();
  const entry: SnapEntry<T> = { value, computedAt: Date.now() };
  setCached(key, entry, opts.snapshotTtlMs);
  redisSet(key, entry, opts.snapshotTtlMs);
  return { value, stale: false, computedAt: entry.computedAt };
}

export async function wrap<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const l1 = getCached<T>(key);
  if (l1 !== undefined) return l1;

  const existing = INFLIGHT.get(key);
  if (existing) return existing as Promise<T>;

  const p = (async () => {
    try {
      const shared = await redisGet<T>(key);
      if (shared !== undefined) {
        setCached(key, shared, ttlMs);
        return shared;
      }
      const value = await loader();
      setCached(key, value, ttlMs);
      redisSet(key, value, ttlMs);
      return value;
    } finally {
      INFLIGHT.delete(key);
    }
  })();

  INFLIGHT.set(key, p);
  return p;
}
