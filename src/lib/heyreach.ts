const BASE = "https://api.heyreach.io/api/public";
const KEY = process.env.HEYREACH_API_KEY || "";

export function heyreachConfigured(): boolean {
  return !!KEY;
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

async function hr<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!KEY) throw new Error("HeyReach API key not configured");
  const res = await fetch(`${BASE}${path}`, {
    method: init.method || "GET",
    headers: { "X-API-KEY": KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: init.body != null ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HeyReach ${path} → ${res.status}`);
  return (await res.json()) as T;
}

// Lightweight key/connection check — the only safe-to-call verify endpoint.
export async function checkHeyreachKey(): Promise<boolean> {
  if (!KEY) return false;
  try {
    const res = await withTimeout(
      fetch(`${BASE}/auth/CheckApiKey`, { headers: { "X-API-KEY": KEY }, cache: "no-store" }),
      6_000,
      null as unknown as Response,
    );
    return !!res && res.ok;
  } catch {
    return false;
  }
}

type Paged = { offset?: number; limit?: number };

export async function heyreachCampaigns({ offset = 0, limit = 50 }: Paged = {}): Promise<unknown> {
  return withTimeout(hr("/campaign/GetAll", { method: "POST", body: { offset, limit } }), 9_000, { items: [], totalCount: 0 });
}

export async function heyreachCampaignById(campaignId: number | string): Promise<unknown> {
  return withTimeout(hr(`/campaign/GetById?campaignId=${encodeURIComponent(String(campaignId))}`), 9_000, null);
}

export async function heyreachConversations(body: Record<string, unknown> = {}): Promise<unknown> {
  return withTimeout(hr("/inbox/GetConversationsV2", { method: "POST", body: { offset: 0, limit: 50, ...body } }), 12_000, { items: [], totalCount: 0 });
}

export async function heyreachOverallStats(body: Record<string, unknown> = {}): Promise<unknown> {
  return withTimeout(hr("/stats/GetOverallStats", { method: "POST", body }), 12_000, null);
}

export async function heyreachLists({ offset = 0, limit = 50 }: Paged = {}): Promise<unknown> {
  return withTimeout(hr("/list/GetAll", { method: "POST", body: { offset, limit } }), 9_000, { items: [], totalCount: 0 });
}
