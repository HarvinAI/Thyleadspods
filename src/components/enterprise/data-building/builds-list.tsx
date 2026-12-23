"use client";

import { useEffect, useState } from "react";
import type { Run } from "@/components/enterprise/data-building/build-progress";

const RUNS_CACHE = new Map<string, Run[]>();
const RUNS_INFLIGHT = new Map<string, Promise<Run[] | null>>();
const RUNS_STORE_KEY = "runs-cache-v1";

function restoreRuns() {
  if (typeof window === "undefined" || RUNS_CACHE.size) return;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(RUNS_STORE_KEY) || "[]") as Array<[string, Run[]]>;
    for (const [k, list] of saved) if (!RUNS_CACHE.has(k)) RUNS_CACHE.set(k, list);
  } catch {}
}

function rememberRuns(key: string, list: Run[]) {
  RUNS_CACHE.set(key, list);
  if (Number(key.split("|")[1]) > 50) return;
  try { window.sessionStorage.setItem(RUNS_STORE_KEY, JSON.stringify(Array.from(RUNS_CACHE.entries()).filter(([k]) => Number(k.split("|")[1]) <= 50).slice(-4))); } catch {}
}

function cachedRuns(actor: string, limit: number) {
  return RUNS_CACHE.get(`${actor}|${limit}`) || (limit < 50 ? RUNS_CACHE.get(`${actor}|50`)?.slice(0, limit) : RUNS_CACHE.get(`${actor}|50`)) || null;
}

function loadRuns(actor: string, limit: number): Promise<Run[] | null> {
  const key = `${actor}|${limit}`;
  const running = RUNS_INFLIGHT.get(key);
  if (running) return running;
  const p = fetch(`/api/data-building/builds?view=list&limit=${limit}${limit > 50 ? "&slim=1" : ""}&actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { runs?: Run[] } | null) => { if (!j) return null; const list = j.runs || []; rememberRuns(key, list); return list; })
    .catch(() => null)
    .finally(() => { RUNS_INFLIGHT.delete(key); });
  RUNS_INFLIGHT.set(key, p);
  return p;
}

export function prefetchRuns(actor: string) {
  if (!actor) return;
  restoreRuns();
  void loadRuns(actor, 50);
}

export function useRuns(actor: string, version: number, limit = 20) {
  const [runs, setRuns] = useState<Run[] | null>(() => cachedRuns(actor, limit));
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    restoreRuns();
    const hit = cachedRuns(actor, limit);
    if (hit) void Promise.resolve().then(() => { if (!off) setRuns((r) => r || hit); });
    loadRuns(actor, limit).then((list) => { if (off) return; setRuns((r) => list || r || []); });
    return () => { off = true; };
  }, [actor, version, limit, tick]);
  useEffect(() => {
    if (!runs?.some((r) => r.status === "queued" || r.status === "running")) return;
    const t = window.setTimeout(() => setTick((x) => x + 1), 6000);
    return () => window.clearTimeout(t);
  }, [runs]);
  return runs;
}

export const ALL_LISTS = 300;

export const profileOfRun = (r: Run, known: string[]) => (r.forCompanyId && known.includes(r.forCompanyId) ? r.forCompanyId : "own");

export function forgetRun(id: string) {
  for (const [k, list] of RUNS_CACHE) rememberRuns(k, list.filter((r) => r.id !== id));
}
