// Thin HTTP client for Instantly's v2 API.
//
// Shapes here follow their published OpenAPI document (api.instantly.ai/openapi/api_v2.json),
// not guesswork. Two of their conventions differ from Smartlead's in ways that silently
// corrupt a campaign if missed, so both are handled explicitly in the adapter:
//   - `days` is an OBJECT keyed "0".."6", not an array
//   - a step's `delay` is the wait BEFORE THE NEXT email (trailing), where Harvin and
//     Smartlead both express it as the wait before THIS one (leading)

const BASE = "https://api.instantly.ai/api/v2";

export type InstantlyCampaign = {
  id: string;
  name: string;
  /** 0 draft · 1 active · 2 paused · 3 completed · 4 subsequences · -1/-2/-99 unhealthy */
  status: number;
  email_list?: string[];
  campaign_schedule?: unknown;
  sequences?: unknown[];
};

export type InstantlyAccount = {
  email: string;
  daily_limit?: number | null;
  /** 1 active · 2 paused · 3 maintenance · -1 connection error · -2 soft bounce · -3 sending error */
  status?: number;
  /** 1 active · 0 paused · -1 banned · -2 spam folder · -3 suspended */
  warmup_status?: number;
  status_message?: { e_message?: string; response?: string } | null;
  first_name?: string;
  last_name?: string;
};

export type InstantlySchedule = {
  start_date?: string | null;
  end_date?: string | null;
  schedules: Array<{
    name: string;
    timing: { from: string; to: string };
    days: Record<string, boolean>;
    timezone: string;
  }>;
};

export function instantlyConfigured(): boolean {
  return !!process.env.INSTANTLY_API_KEY;
}

function apiKey(): string {
  const k = process.env.INSTANTLY_API_KEY;
  if (!k) throw new Error("INSTANTLY_API_KEY is not set");
  return k;
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 30_000);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: init.method || "GET",
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        "Content-Type": "application/json",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: ctrl.signal,
      cache: "no-store",
    });
    const text = await res.text();
    if (!res.ok) {
      // 402 means the workspace has no active plan — a distinct, actionable failure that
      // reads as a mysterious auth problem if it is folded into a generic message.
      const hint = res.status === 402 ? " (Instantly workspace has no active paid plan)"
        : res.status === 401 ? " (API key rejected — v2 keys are separate from v1)"
        : "";
      throw new Error(`Instantly ${res.status}${hint}: ${text.slice(0, 300)}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  } finally {
    clearTimeout(timer);
  }
}

export const instantlyGet = <T>(path: string) => request<T>(path);
export const instantlyPost = <T>(path: string, body?: unknown) => request<T>(path, { method: "POST", body });
export const instantlyPatch = <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body });
export const instantlyDelete = <T>(path: string, body?: unknown) => request<T>(path, { method: "DELETE", body });

export function createInstantlyCampaign(payload: Record<string, unknown>): Promise<InstantlyCampaign> {
  return instantlyPost<InstantlyCampaign>("/campaigns", payload);
}

export function patchInstantlyCampaign(id: string, payload: Record<string, unknown>): Promise<InstantlyCampaign> {
  return instantlyPatch<InstantlyCampaign>(`/campaigns/${encodeURIComponent(id)}`, payload);
}

export function getInstantlyCampaign(id: string): Promise<InstantlyCampaign> {
  return instantlyGet<InstantlyCampaign>(`/campaigns/${encodeURIComponent(id)}`);
}

export function activateInstantlyCampaign(id: string): Promise<InstantlyCampaign> {
  return instantlyPost<InstantlyCampaign>(`/campaigns/${encodeURIComponent(id)}/activate`);
}

export function pauseInstantlyCampaign(id: string): Promise<InstantlyCampaign> {
  return instantlyPost<InstantlyCampaign>(`/campaigns/${encodeURIComponent(id)}/pause`);
}

export function deleteInstantlyCampaign(id: string): Promise<unknown> {
  return instantlyDelete(`/campaigns/${encodeURIComponent(id)}`);
}

export type BulkAddResult = {
  status?: string;
  total_sent?: number;
  leads_uploaded?: number;
  duplicated_leads?: number;
  skipped_count?: number;
  invalid_email_count?: number;
};

/** Up to 1000 per call; the response is a summary, so partial failures are silent. */
export function addInstantlyLeads(campaignId: string, leads: Array<Record<string, unknown>>): Promise<BulkAddResult> {
  return instantlyPost<BulkAddResult>("/leads/add", { campaign_id: campaignId, leads, skip_if_in_campaign: true });
}

export function deleteInstantlyLead(leadId: string): Promise<unknown> {
  return instantlyDelete(`/leads/${encodeURIComponent(leadId)}`);
}

/** Walk the cursor-paginated account list. The cursor is opaque — never parse it. */
export async function listInstantlyAccounts(max = 1000): Promise<InstantlyAccount[]> {
  const out: InstantlyAccount[] = [];
  let cursor = "";
  for (let page = 0; page < 20 && out.length < max; page++) {
    const q = new URLSearchParams({ limit: "100" });
    if (cursor) q.set("starting_after", cursor);
    const r = await instantlyGet<{ items?: InstantlyAccount[]; next_starting_after?: string }>(`/accounts?${q}`);
    const items = r.items || [];
    out.push(...items);
    if (!r.next_starting_after || items.length === 0) break;
    cursor = r.next_starting_after;
  }
  return out;
}

export type InstantlyAnalytics = {
  campaign_id?: string;
  campaign_status?: number;
  emails_sent_count?: number;
  open_count?: number;
  open_count_unique?: number;
  reply_count?: number;
  reply_count_unique?: number;
  bounced_count?: number;
  unsubscribed_count?: number;
  leads_count?: number;
  contacted_count?: number;
  completed_count?: number;
  /** Present on the overview endpoint only. */
  new_leads_contacted_count?: number;
  total_interested?: number;
  total_meeting_booked?: number;
  total_opportunities?: number;
};

/**
 * A campaign's counters.
 *
 * `/campaigns/analytics` is the endpoint their OpenAPI document names, and it answers
 * with an empty array — for one campaign, for all campaigns, with `id`, with
 * `campaign_id`, and with no parameter at all (verified against a live account,
 * 2026-09-23). `/campaigns/analytics/overview` answers properly, so that is asked first
 * and the documented endpoint is kept as a fallback in case it starts working or behaves
 * differently on another account.
 */
export async function getInstantlyAnalytics(campaignId: string): Promise<InstantlyAnalytics | null> {
  const overview = await instantlyGet<InstantlyAnalytics | null>(
    `/campaigns/analytics/overview?campaign_id=${encodeURIComponent(campaignId)}`,
  ).catch(() => null);
  if (overview && typeof overview === "object" && !Array.isArray(overview)) return overview;

  // The documented endpoint returns a bare array, not the {items} envelope the list
  // endpoints use.
  const rows = await instantlyGet<InstantlyAnalytics[]>(`/campaigns/analytics?id=${encodeURIComponent(campaignId)}`)
    .catch(() => null);
  return Array.isArray(rows) ? rows[0] || null : null;
}

export type InstantlyLead = {
  id?: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  company_domain?: string;
  website?: string;
  job_title?: string;
  status?: number;
  email_open_count?: number;
  email_reply_count?: number;
  email_click_count?: number;
  timestamp_created?: string;
  timestamp_updated?: string;
};

/**
 * The people in a campaign.
 *
 * Paged with `starting_after`, not an offset — the list is keyed by the last id seen, so
 * a page boundary cannot silently skip or repeat a lead while somebody is adding them.
 */
export async function listInstantlyCampaignLeads(campaignId: string, max = 500): Promise<InstantlyLead[]> {
  const out: InstantlyLead[] = [];
  let after: string | undefined;
  for (let page = 0; page < 20 && out.length < max; page++) {
    const body: Record<string, unknown> = { campaign_ids: [campaignId], limit: Math.min(100, max - out.length) };
    if (after) body.starting_after = after;
    const res = await instantlyPost<{ items?: InstantlyLead[]; next_starting_after?: string }>("/leads/list", body)
      .catch(() => null);
    const items = res?.items;
    if (!Array.isArray(items) || items.length === 0) break;
    out.push(...items);
    after = res?.next_starting_after;
    if (!after) break;
  }
  return out;
}

export type InstantlyDailyRow = { date?: string; sent?: number; replies?: number; opens?: number; clicks?: number };

/** Sends and replies per day — the campaign trend. Empty until the campaign has sent. */
export function getInstantlyDaily(campaignId: string): Promise<InstantlyDailyRow[]> {
  return instantlyGet<InstantlyDailyRow[]>(`/campaigns/analytics/daily?campaign_id=${encodeURIComponent(campaignId)}`)
    .then((r) => (Array.isArray(r) ? r : []))
    .catch(() => []);
}

export type InstantlyStepRow = { step?: number; sent?: number; opened?: number; replies?: number; bounced?: number; unsubscribed?: number };

/** Per-step performance, for the sequence breakdown. */
export function getInstantlySteps(campaignId: string): Promise<InstantlyStepRow[]> {
  return instantlyGet<InstantlyStepRow[]>(`/campaigns/analytics/steps?campaign_id=${encodeURIComponent(campaignId)}`)
    .then((r) => (Array.isArray(r) ? r : []))
    .catch(() => []);
}
