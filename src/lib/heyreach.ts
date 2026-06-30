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

export type HeyreachCampaign = {
  id: number;
  name: string;
  status: string;
  creationTime?: string;
  startedAt?: string;
  linkedInUserListName?: string;
  campaignAccountIds?: number[];
  progressStats?: Record<string, number>;
};

// Page through every campaign once (capped) — used for per-client mapping + scoping.
export async function heyreachAllCampaigns(): Promise<HeyreachCampaign[]> {
  if (!KEY) return [];
  const out: HeyreachCampaign[] = [];
  for (let page = 0; page < 6; page++) {
    const data = await withTimeout(
      hr<{ items?: HeyreachCampaign[]; totalCount?: number }>("/campaign/GetAll", { method: "POST", body: { offset: page * 100, limit: 100 } }),
      9_000,
      { items: [] },
    ).catch(() => ({ items: [] as HeyreachCampaign[] }));
    const items = Array.isArray(data.items) ? data.items : [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

export type HeyreachDayStat = {
  connectionsSent: number; connectionsAccepted: number;
  messagesSent: number; totalMessageStarted: number; totalMessageReplies: number;
  inmailMessagesSent: number; totalInmailStarted: number; totalInmailReplies: number;
  autoTaggedInterested: number; uniqueLeadsContacted: number;
};

export async function heyreachStatsFor(campaignIds: number[], accountIds: number[], startDate: string, endDate: string): Promise<Record<string, HeyreachDayStat> | null> {
  if (!KEY || campaignIds.length === 0) return null;
  try {
    const data = await withTimeout(
      hr<{ byDayStats?: Record<string, HeyreachDayStat> }>("/stats/GetOverallStats", { method: "POST", body: { accountIds, campaignIds, startDate, endDate } }),
      12_000,
      null as unknown as { byDayStats?: Record<string, HeyreachDayStat> },
    );
    return data?.byDayStats || null;
  } catch {
    return null;
  }
}

export async function heyreachConversationsFor(campaignIds: number[], offset = 0, limit = 50): Promise<{ items: Array<Record<string, unknown>>; totalCount: number }> {
  if (!KEY) return { items: [], totalCount: 0 };
  try {
    const filters = campaignIds.length > 0 ? { campaignIds } : {};
    const data = await withTimeout(
      hr<{ items?: Array<Record<string, unknown>>; totalCount?: number }>("/inbox/GetConversationsV2", { method: "POST", body: { filters, offset, limit } }),
      12_000,
      { items: [], totalCount: 0 },
    );
    return { items: Array.isArray(data.items) ? data.items : [], totalCount: data.totalCount || 0 };
  } catch {
    return { items: [], totalCount: 0 };
  }
}
