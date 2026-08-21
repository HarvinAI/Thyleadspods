"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CACHE = new Map<string, unknown>();
const INFLIGHT = new Map<string, Promise<unknown>>();

const STORAGE_KEY = "ucf-cache-v1";
const MAX_PERSIST_BYTES = 2_000_000;

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function hydrateFromStorage(): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) CACHE.set(k, v);
  } catch {}
}

function schedulePersist(): void {
  if (typeof window === "undefined") return;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const obj: Record<string, unknown> = {};
      for (const [k, v] of CACHE.entries()) obj[k] = v;
      const serialized = JSON.stringify(obj);
      if (serialized.length > MAX_PERSIST_BYTES) return;
      window.sessionStorage.setItem(STORAGE_KEY, serialized);
    } catch {}
  }, 400);
}

function cacheSet<T>(key: string, value: T): void {
  CACHE.set(key, value);
  schedulePersist();
}

/**
 * Keep the object we already have when the server sends back the same thing.
 *
 * Every revalidation — the 30-second poll, the refetch after a save, the refresh on tab
 * focus — produced a brand-new object graph, so React saw new props for every row and
 * re-rendered the entire table even though nothing had changed. That full replacement is
 * what reads as a flicker: avatars remount, cards recount, and anything mid-interaction
 * is rebuilt underneath you.
 *
 * Comparing serialised payloads costs a few milliseconds; re-rendering thousands of rows
 * for no reason costs considerably more, and is visible.
 */
function sameShape(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

hydrateFromStorage();

export function primeCache<T>(key: string, value: T): void {
  cacheSet(key, value);
}

export function invalidateCache(key: string): void {
  CACHE.delete(key);
  INFLIGHT.delete(key);
  schedulePersist();
}

function fetchAndStore<T>(key: string, force = false): Promise<T> {
  let p = INFLIGHT.get(key) as Promise<T> | undefined;
  if (!p || force) {
    p = fetch(key, { cache: "no-store" }).then(async (res) => {
      const json = await res.json();
      if (!res.ok) throw new Error((json && json.error) || `Request failed (${res.status})`);
      return json as T;
    });
    INFLIGHT.set(key, p);
  }
  return p.then((json) => {
    INFLIGHT.delete(key);
    const prev = CACHE.get(key);
    // Unchanged payload: hand back the reference the UI is already rendering, so nothing
    // downstream is told it has new data.
    if (prev !== undefined && sameShape(prev, json)) return prev as T;
    cacheSet(key, json);
    return json;
  }).catch((e) => {
    INFLIGHT.delete(key);
    throw e;
  });
}

export function prefetch(keys: Array<string | null | undefined>): void {
  for (const key of keys) {
    if (!key) continue;
    if (CACHE.has(key) || INFLIGHT.has(key)) continue;
    void fetchAndStore(key).catch(() => undefined);
  }
}

/**
 * Stale-while-revalidate fetch hook.
 * - Returns cached data instantly (loading=false) when available, then revalidates in the background.
 * - Dedupes concurrent requests for the same key across components.
 * - Persists the cache to sessionStorage so reloads render instantly.
 * - `key` of null disables fetching (e.g. while auth is resolving).
 */
export function useCachedFetch<T = unknown>(key: string | null, opts?: { enabled?: boolean }) {
  const enabled = (opts?.enabled ?? true) && !!key;
  const [data, setData] = useState<T | null>(() => (key && CACHE.has(key) ? (CACHE.get(key) as T) : null));
  const [loading, setLoading] = useState<boolean>(() => enabled && !(key && CACHE.has(key)));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const activeKey = useRef<string | null>(key);
  activeKey.current = key;

  const run = useCallback(async (force: boolean) => {
    if (!key) return;
    const hasCache = CACHE.has(key);
    if (hasCache) { setData(CACHE.get(key) as T); setLoading(false); }
    else setLoading(true);
    setRefreshing(true);
    setError("");
    try {
      const json = await fetchAndStore<T>(key, force);
      if (activeKey.current === key) setData(json);
    } catch (e) {
      if (activeKey.current === key && !CACHE.has(key)) setError(e instanceof Error ? e.message : "Network error");
    } finally {
      if (activeKey.current === key) { setLoading(false); setRefreshing(false); }
    }
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    void run(false);
  }, [enabled, run]);

  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => { if (document.visibilityState === "visible") void run(true); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [enabled, run]);

  const refresh = useCallback(() => run(true), [run]);

  const mutate = useCallback((updater: T | ((prev: T | null) => T)) => {
    setData((prev) => {
      const next = typeof updater === "function" ? (updater as (p: T | null) => T)(prev) : updater;
      if (key) cacheSet(key, next);
      return next;
    });
  }, [key]);

  return { data, loading, refreshing, error, refresh, mutate, setData };
}
