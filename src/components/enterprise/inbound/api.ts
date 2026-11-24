"use client";

import { useCallback, useEffect, useState } from "react";

export function useInbound<T>(actor: string, params: Record<string, string | number | undefined> | null, version = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loadedKey, setLoadedKey] = useState("");
  let key = "";
  if (params) {
    const sp = new URLSearchParams({ actor });
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") sp.set(k, String(v));
    key = `${sp.toString()}#${version}`;
  }
  useEffect(() => {
    if (!actor || !key) return;
    let cancelled = false;
    fetch(`/api/inbound?${key.split("#")[0]}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (cancelled) return;
        if (!r.ok || !j) { setError(j?.error || "Couldn't load data. Try again."); return; }
        setError("");
        setData(j as T);
      })
      .catch(() => { if (!cancelled) setError("Couldn't load data. Check your connection and try again."); })
      .finally(() => { if (!cancelled) setLoadedKey(key); });
    return () => { cancelled = true; };
  }, [actor, key]);
  return { data, error, loading: !!key && loadedKey !== key, setData };
}

export function usePost(actor: string) {
  return useCallback(async <T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T & { error?: string; errors?: string[] }> => {
    const r = await fetch("/api/inbound", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action, ...body }) }).catch(() => null);
    if (!r) return { error: "Network error. Check your connection and try again." } as T & { error?: string };
    const j = await r.json().catch(() => ({ error: `Something went wrong (${r.status}). Try again.` }));
    if (!r.ok && !j.error) j.error = `Something went wrong (${r.status}). Try again.`;
    return j;
  }, [actor]);
}
