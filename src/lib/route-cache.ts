import { connectDB } from "@/lib/mongodb";
import SmartleadCache from "@/lib/models/smartlead-cache";
import { capMap, guardMap, relieve } from "@/lib/mem-guard";

type CacheRecord = { value: unknown; expiresAt: number };

const memory = guardMap("routeCache", new Map<string, CacheRecord>(), 0);
const inFlight = new Map<string, Promise<unknown>>();

export type CachedResponse<T> = {
  data: T;
  cached: boolean;
  warming: boolean;
  fetchedAt: string | null;
};

export type CachedResponseOptions<T> = {
  ttlMs: number;
  staleMs?: number;
  deadlineMs?: number;
  coldFallback: T;
  compute: () => Promise<T>;
};

async function persist(key: string, data: unknown) {
  try {
    await connectDB();
    await SmartleadCache.updateOne(
      { path: key },
      { $set: { path: key, data, fetchedAt: new Date(), refreshingAt: null } },
      { upsert: true },
    );
  } catch {}
}

function refresh<T>(key: string, opts: CachedResponseOptions<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const p = (async () => {
    try {
      const data = await opts.compute();
      memory.set(key, { value: data, expiresAt: Date.now() + opts.ttlMs }); capMap(memory, 500); relieve();
      await persist(key, data);
      return data;
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, p);
  return p;
}

export async function getCachedResponse<T>(key: string, opts: CachedResponseOptions<T>): Promise<CachedResponse<T>> {
  const now = Date.now();
  const staleMs = opts.staleMs ?? 24 * 60 * 60_000;

  const mem = memory.get(key);
  if (mem && mem.expiresAt > now) {
    return { data: mem.value as T, cached: true, warming: false, fetchedAt: new Date(mem.expiresAt - opts.ttlMs).toISOString() };
  }

  let stored: { data: unknown; fetchedAt: Date } | null = null;
  try {
    await connectDB();
    stored = await SmartleadCache.findOne({ path: key }).lean<{ data: unknown; fetchedAt: Date }>();
  } catch {}

  if (stored) {
    const age = now - new Date(stored.fetchedAt).getTime();
    if (age < opts.ttlMs) {
      memory.set(key, { value: stored.data, expiresAt: now + (opts.ttlMs - age) });
      return { data: stored.data as T, cached: true, warming: false, fetchedAt: new Date(stored.fetchedAt).toISOString() };
    }
    if (age < staleMs) {
      memory.set(key, { value: stored.data, expiresAt: now + 30_000 });
      void refresh(key, opts).catch(() => undefined);
      return { data: stored.data as T, cached: true, warming: true, fetchedAt: new Date(stored.fetchedAt).toISOString() };
    }
  }

  const refreshPromise = refresh(key, opts).catch(() => opts.coldFallback);

  if (opts.deadlineMs && opts.deadlineMs > 0) {
    const deadline = new Promise<CachedResponse<T>>((resolve) => {
      setTimeout(() => resolve({ data: opts.coldFallback, cached: false, warming: true, fetchedAt: null }), opts.deadlineMs);
    });
    const live = refreshPromise.then<CachedResponse<T>>((data) => ({ data, cached: false, warming: false, fetchedAt: new Date().toISOString() }));
    return Promise.race([live, deadline]);
  }

  const data = await refreshPromise;
  return { data, cached: false, warming: false, fetchedAt: new Date().toISOString() };
}

export function invalidateRouteCache(key: string) {
  memory.delete(key);
  inFlight.delete(key);
}
