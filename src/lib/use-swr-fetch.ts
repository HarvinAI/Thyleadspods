"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type CacheEntry<T> = {
  data: T;
  fetchedAt: number;
  error?: string;
};

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const subscribers = new Map<string, Set<() => void>>();

function emit(key: string) {
  subscribers.get(key)?.forEach((cb) => cb());
}

function subscribe(key: string, cb: () => void): () => void {
  let set = subscribers.get(key);
  if (!set) {
    set = new Set();
    subscribers.set(key, set);
  }
  set.add(cb);
  return () => {
    const s = subscribers.get(key);
    s?.delete(cb);
    if (s && s.size === 0) subscribers.delete(key);
  };
}

async function fetchAndCache<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  if (inflight.has(key)) return inflight.get(key) as Promise<T>;
  const p = (async () => {
    try {
      const data = await fetcher();
      cache.set(key, { data, fetchedAt: Date.now() });
      emit(key);
      return data;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Fetch failed";
      const existing = cache.get(key);
      cache.set(key, { data: (existing?.data as T) ?? (undefined as unknown as T), fetchedAt: existing?.fetchedAt ?? 0, error: message });
      emit(key);
      throw e;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

/**
 * Tiny SWR-style fetch hook.
 *
 * - Cached data renders immediately on remount (no flash of loading).
 * - When `staleMs` has elapsed since the last fetch, re-validates in the background.
 * - Multiple components subscribing to the same `key` share one in-flight fetch.
 *
 * Pass `null` as the key to disable.
 */
export function useSwrFetch<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  opts?: { staleMs?: number },
): {
  data: T | undefined;
  loading: boolean;
  error: string;
  revalidate: () => Promise<void>;
  mutate: (next: T | ((prev: T | undefined) => T)) => void;
} {
  const staleMs = opts?.staleMs ?? 60_000;
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const [, force] = useState(0);
  useEffect(() => {
    if (!key) return;
    const unsub = subscribe(key, () => force((n) => n + 1));
    return unsub;
  }, [key]);

  const entry = key ? (cache.get(key) as CacheEntry<T> | undefined) : undefined;
  const [loading, setLoading] = useState<boolean>(!entry && !!key);

  useEffect(() => {
    if (!key) { setLoading(false); return; }
    const current = cache.get(key) as CacheEntry<T> | undefined;
    const fresh = current && Date.now() - current.fetchedAt < staleMs;
    if (!current) {
      setLoading(true);
      void fetchAndCache(key, fetcherRef.current).catch(() => {}).finally(() => setLoading(false));
    } else if (!fresh) {
      // Stale-while-revalidate: render existing data, refetch in background.
      void fetchAndCache(key, fetcherRef.current).catch(() => {});
    }
  }, [key, staleMs]);

  const revalidate = useCallback(async () => {
    if (!key) return;
    setLoading(true);
    try { await fetchAndCache(key, fetcherRef.current); }
    catch {}
    finally { setLoading(false); }
  }, [key]);

  const mutate = useCallback((next: T | ((prev: T | undefined) => T)) => {
    if (!key) return;
    const current = cache.get(key) as CacheEntry<T> | undefined;
    const nextData = typeof next === "function" ? (next as (prev: T | undefined) => T)(current?.data) : next;
    cache.set(key, { data: nextData, fetchedAt: Date.now() });
    emit(key);
  }, [key]);

  return {
    data: entry?.data,
    loading,
    error: entry?.error ?? "",
    revalidate,
    mutate,
  };
}

/** Clear a cached entry (and any in-flight request) so the next subscriber refetches. */
export function invalidateSwr(key: string): void {
  cache.delete(key);
  inflight.delete(key);
  emit(key);
}
