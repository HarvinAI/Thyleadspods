"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CACHE = new Map<string, unknown>();
const INFLIGHT = new Map<string, Promise<unknown>>();

export function primeCache<T>(key: string, value: T): void {
  CACHE.set(key, value);
}

export function invalidateCache(key: string): void {
  CACHE.delete(key);
  INFLIGHT.delete(key);
}

/**
 * Stale-while-revalidate fetch hook.
 * - Returns cached data instantly (loading=false) when available, then revalidates in the background.
 * - Dedupes concurrent requests for the same key across components.
 * - `key` of null disables fetching (e.g. while auth is resolving).
 */
export function useCachedFetch<T = unknown>(key: string | null, opts?: { enabled?: boolean }) {
  const enabled = (opts?.enabled ?? true) && !!key;
  const [data, setData] = useState<T | null>(() => (key && CACHE.has(key) ? (CACHE.get(key) as T) : null));
  const [loading, setLoading] = useState<boolean>(() => enabled && !(key && CACHE.has(key)));
  const [error, setError] = useState("");
  const activeKey = useRef<string | null>(key);
  activeKey.current = key;

  const run = useCallback(async (force: boolean) => {
    if (!key) return;
    const hasCache = CACHE.has(key);
    if (hasCache) { setData(CACHE.get(key) as T); setLoading(false); }
    else setLoading(true);
    setError("");
    try {
      let p = INFLIGHT.get(key);
      if (!p || force) {
        p = fetch(key, { cache: "no-store" }).then(async (res) => {
          const json = await res.json();
          if (!res.ok) throw new Error((json && json.error) || `Request failed (${res.status})`);
          return json;
        });
        INFLIGHT.set(key, p);
      }
      const json = (await p) as T;
      INFLIGHT.delete(key);
      CACHE.set(key, json);
      if (activeKey.current === key) setData(json);
    } catch (e) {
      INFLIGHT.delete(key);
      if (activeKey.current === key && !CACHE.has(key)) setError(e instanceof Error ? e.message : "Network error");
    } finally {
      if (activeKey.current === key) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    void run(false);
  }, [enabled, run]);

  const refresh = useCallback(() => run(true), [run]);

  const mutate = useCallback((updater: T | ((prev: T | null) => T)) => {
    setData((prev) => {
      const next = typeof updater === "function" ? (updater as (p: T | null) => T)(prev) : updater;
      if (key) CACHE.set(key, next);
      return next;
    });
  }, [key]);

  return { data, loading, error, refresh, mutate, setData };
}
