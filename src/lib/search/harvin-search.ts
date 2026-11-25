import type { SearchRequest } from "@/lib/search/engine/types";

export const harvinSearchConfigured = () => !!(process.env.HARVIN_SEARCH_URL || "").trim();

async function call<T>(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const base = (process.env.HARVIN_SEARCH_URL || "").trim().replace(/\/+$/, "");
  if (!base) throw new Error("HARVIN_SEARCH_URL is not set");
  const token = (process.env.HARVIN_SEARCH_TOKEN || "").trim();
  const r = await fetch(`${base}${path}`, {
    method: init.method || (init.body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
  });
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || `Search service returned ${r.status}`);
  return j;
}

export const harvinSearch = (req: SearchRequest) => call<Record<string, unknown>>("/search", { body: req });
export const harvinSuggest = (q: string, mode: "suggest" | "fuzzy" = "suggest", k = 8) => call<Record<string, unknown>>(`/suggest?q=${encodeURIComponent(q)}&mode=${mode}&k=${k}`, { timeoutMs: 5_000 });
export const harvinStatus = () => call<Record<string, unknown>>("/status", { timeoutMs: 8_000 });
export const harvinSync = (action: "full" | "pause" | "resume", actor: string) => call<Record<string, unknown>>("/admin/sync", { body: { action, actor } });
export const harvinCompact = () => call<Record<string, unknown>>("/admin/compact", { body: {}, timeoutMs: 600_000 });
