import { wrap } from "@/lib/server-cache";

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

// Write helper that surfaces HeyReach's validation/error message (not just the status).
async function hrWrite<T>(path: string, body: unknown): Promise<T> {
  if (!KEY) throw new Error("HeyReach API key not configured");
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "X-API-KEY": KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body ?? {}),
    cache: "no-store",
  });
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-json body */ }
  if (!res.ok) {
    const j = json as { errorMessage?: string; errors?: Record<string, string[]>; title?: string } | null;
    let msg = j?.errorMessage || j?.title || "";
    if (!msg && j?.errors) {
      msg = Object.entries(j.errors).map(([k, v]) => `${k}: ${(Array.isArray(v) ? v : [String(v)]).join(", ")}`).join("; ");
    }
    throw new Error(msg || text || `HeyReach ${path} → ${res.status}`);
  }
  return json as T;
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

// Send a reply into an existing LinkedIn conversation. HeyReach identifies the
// thread by its conversationId; we also pass the sender account + correspondent
// profile so the call still resolves if only those are available.
export async function heyreachSendMessage(input: {
  conversationId?: string | number;
  accountId?: number | string;
  profileUrl?: string;
  message: string;
}): Promise<unknown> {
  const body: Record<string, unknown> = { message: input.message };
  if (input.conversationId !== undefined && input.conversationId !== null && input.conversationId !== "") {
    body.conversationId = input.conversationId;
  }
  if (input.accountId !== undefined && input.accountId !== null && input.accountId !== "") {
    body.linkedInAccountId = input.accountId;
  }
  if (input.profileUrl) body.profileUrl = input.profileUrl;
  return hrWrite("/inbox/SendMessage", body);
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

// Per-campaign lead progress ("Lead Analytics") — each lead's status, last action, and why it stalled.
export async function heyreachCampaignLeads(campaignId: number, offset = 0, limit = 25): Promise<{ items: Array<Record<string, unknown>>; totalCount: number }> {
  if (!KEY) return { items: [], totalCount: 0 };
  try {
    const data = await withTimeout(
      hr<{ items?: Array<Record<string, unknown>>; totalCount?: number }>("/campaign/GetLeadsFromCampaign", { method: "POST", body: { campaignId, offset, limit } }),
      12_000,
      { items: [], totalCount: 0 },
    );
    return { items: Array.isArray(data.items) ? data.items : [], totalCount: data.totalCount || 0 };
  } catch {
    return { items: [], totalCount: 0 };
  }
}

/** Every conversation in the workspace, paged, newest first as HeyReach returns them. */
async function heyreachAllConversations(max = 400): Promise<Array<Record<string, unknown>>> {
  if (!KEY) return [];
  const out: Array<Record<string, unknown>> = [];
  for (let page = 0; page * 100 < max; page++) {
    const data = await withTimeout(
      hr<{ items?: Array<Record<string, unknown>> }>("/inbox/GetConversationsV2", {
        method: "POST",
        body: { offset: page * 100, limit: 100 },
      }),
      12_000,
      { items: [] },
    ).catch(() => ({ items: [] as Array<Record<string, unknown>> }));
    const items = Array.isArray(data.items) ? data.items : [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

/**
 * Which campaigns a conversation says it belongs to.
 *
 * HeyReach does not put a campaign on the conversation itself. The attribution it does
 * carry is on the lead: an auto-tag naming the campaign that earned the tag. So that is
 * where this looks, with the top-level fields checked first in case a future payload
 * starts carrying them.
 */
export function conversationCampaignIds(convo: Record<string, unknown>): number[] {
  const out = new Set<number>();
  const push = (v: unknown) => {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) out.add(n);
  };
  push(convo.campaignId);
  if (Array.isArray(convo.campaignIds)) for (const v of convo.campaignIds) push(v);
  const profile = (convo.correspondentProfile || {}) as Record<string, unknown>;
  for (const key of ["autoTags", "tags"]) {
    const tags = profile[key];
    if (!Array.isArray(tags)) continue;
    for (const t of tags) push((t as Record<string, unknown>)?.campaignId);
  }
  return Array.from(out);
}

/** The LinkedIn account the conversation happened on — i.e. which of our senders. */
export function conversationAccountId(convo: Record<string, unknown>): number | null {
  const direct = Number(convo.linkedInAccountId ?? convo.linkedinAccountId);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const acct = (convo.linkedInAccount || convo.linkedinAccount || {}) as Record<string, unknown>;
  const nested = Number(acct.id);
  return Number.isFinite(nested) && nested > 0 ? nested : null;
}

export type ConversationScope = {
  /** The campaigns whose conversations are wanted. */
  campaignIds: number[];
  /**
   * Campaigns that belong to somebody else. Their sender accounts are excluded from the
   * fallback below, so one client's replies can never surface in another's inbox.
   *
   * Left out, EVERY other campaign counts as foreign. That is the strict reading, and the
   * right default for a caller that cannot tell which campaigns share an owner — a caller
   * that can (the client inbox knows the mappings) should pass the list, or campaigns
   * nobody has claimed would disqualify their own client's senders.
   */
  foreignCampaignIds?: number[];
  /** Fall back to sender-account attribution for untagged conversations (default true). */
  senderFallback?: boolean;
};

/**
 * A client's LinkedIn conversations.
 *
 * HeyReach's own `filters.campaignIds` on GetConversationsV2 returns an empty list for
 * every campaign we have tried, including ones with replies sitting in the workspace —
 * so a client with four genuine replies saw "No replies yet." Asking the provider to do
 * the filtering is therefore not an option; the attribution happens here.
 *
 * A conversation is this client's when either:
 *   - the lead carries an auto-tag naming one of their campaigns (exact, and it wins
 *     outright — a tag naming somebody else's campaign excludes the conversation), or
 *   - it happened on a LinkedIn account that only their campaigns send from. Most
 *     conversations are never auto-tagged (a tag is applied when HeyReach classifies a
 *     reply), so without this fallback the inbox would still be nearly empty. Senders
 *     shared with another client's campaigns are excluded from it, because then the
 *     account no longer identifies whose conversation this is.
 */
export async function heyreachConversationsFor(
  scope: number[] | ConversationScope,
  offset = 0,
  limit = 50,
): Promise<{ items: Array<Record<string, unknown>>; totalCount: number }> {
  if (!KEY) return { items: [], totalCount: 0 };
  const { campaignIds, foreignCampaignIds, senderFallback = true } = Array.isArray(scope)
    ? ({ campaignIds: scope } as ConversationScope)
    : scope;
  if (campaignIds.length === 0) return { items: [], totalCount: 0 };

  try {
    const mineCampaigns = new Set(campaignIds);
    const foreignCampaigns = foreignCampaignIds
      ? new Set(foreignCampaignIds.filter((id) => !mineCampaigns.has(id)))
      : null;

    const [campaigns, convos] = await Promise.all([
      senderFallback
        ? wrap("heyreach-all-campaigns", 60_000, () => heyreachAllCampaigns())
        : Promise.resolve([] as HeyreachCampaign[]),
      wrap("heyreach-conversations-all", 30_000, () => heyreachAllConversations()),
    ]);

    const mineSenders = new Set<number>();
    const foreignSenders = new Set<number>();
    for (const c of campaigns) {
      const accounts = Array.isArray(c.campaignAccountIds) ? c.campaignAccountIds : [];
      const isMine = mineCampaigns.has(c.id);
      const isForeign = !isMine && (foreignCampaigns ? foreignCampaigns.has(c.id) : true);
      if (!isMine && !isForeign) continue;
      const bucket = isMine ? mineSenders : foreignSenders;
      for (const a of accounts) if (Number.isFinite(a)) bucket.add(Number(a));
    }
    for (const a of foreignSenders) mineSenders.delete(a);

    const items = convos.filter((c) => {
      const tagged = conversationCampaignIds(c);
      if (tagged.length > 0) return tagged.some((id) => mineCampaigns.has(id));
      if (!senderFallback) return false;
      const acct = conversationAccountId(c);
      return acct !== null && mineSenders.has(acct);
    });

    return { items: items.slice(offset, offset + limit), totalCount: items.length };
  } catch {
    return { items: [], totalCount: 0 };
  }
}

// ── Sender (LinkedIn) accounts ──────────────────────────────────────────────
export type HeyreachSender = {
  id: number;
  emailAddress?: string;
  firstName?: string;
  lastName?: string;
  isActive?: boolean;
  authIsValid?: boolean;
  activeCampaigns?: number;
  profileUrl?: string;
};

export async function heyreachAllSenders(): Promise<HeyreachSender[]> {
  if (!KEY) return [];
  const out: HeyreachSender[] = [];
  for (let page = 0; page < 5; page++) {
    const data = await withTimeout(
      hr<{ items?: HeyreachSender[] }>("/li_account/GetAll", { method: "POST", body: { offset: page * 100, limit: 100 } }),
      9_000,
      { items: [] },
    ).catch(() => ({ items: [] as HeyreachSender[] }));
    const items = Array.isArray(data.items) ? data.items : [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

// ── Lead lists ──────────────────────────────────────────────────────────────
export type HeyreachList = {
  id: number;
  name: string;
  totalItemsCount?: number;
  listType?: string;
  campaignIds?: number[];
  creationTime?: string;
};

export async function heyreachAllLists(): Promise<HeyreachList[]> {
  if (!KEY) return [];
  const out: HeyreachList[] = [];
  for (let page = 0; page < 6; page++) {
    const data = await withTimeout(
      hr<{ items?: HeyreachList[] }>("/list/GetAll", { method: "POST", body: { offset: page * 100, limit: 100 } }),
      9_000,
      { items: [] },
    ).catch(() => ({ items: [] as HeyreachList[] }));
    const items = Array.isArray(data.items) ? data.items : [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

export async function heyreachCreateList(name: string): Promise<{ id?: number } & Record<string, unknown>> {
  return hrWrite("/list/CreateEmptyList", { name });
}

// ── Campaign create + lifecycle ─────────────────────────────────────────────
export type HeyreachSeqStep = {
  type: "CONNECTION_REQUEST" | "MESSAGE" | "INMAIL" | "VIEW_PROFILE" | "FOLLOW";
  message?: string;
  subject?: string;
  delayDays?: number;
};

export type HeyreachSchedule = {
  dailyStartTime: string;
  dailyEndTime: string;
  timeZoneId: string;
  enabledMonday: boolean;
  enabledTuesday: boolean;
  enabledWednesday: boolean;
  enabledThursday: boolean;
  enabledFriday: boolean;
  enabledSaturday: boolean;
  enabledSunday: boolean;
};

export type HeyreachCreateCampaignInput = {
  name: string;
  linkedInAccountIds: number[];
  linkedInUserListId: number;
  steps: HeyreachSeqStep[];
  schedule?: HeyreachSchedule;
  excludeContactedFromOtherCampaigns?: boolean;
  excludeHasOtherAccConversations?: boolean;
  excludeContactedFromSenderInOtherCampaign?: boolean;
};

export const HEYREACH_DEFAULT_SCHEDULE: HeyreachSchedule = {
  dailyStartTime: "09:00:00",
  dailyEndTime: "17:00:00",
  timeZoneId: "Asia/Kolkata",
  enabledMonday: true,
  enabledTuesday: true,
  enabledWednesday: true,
  enabledThursday: true,
  enabledFriday: true,
  enabledSaturday: false,
  enabledSunday: false,
};

// HeyReach rejects delay 00:00:00 — minimum is 3 HOURS; whole-day waits use DAY.
function delayFields(delayDays?: number): { actionDelay: number; actionDelayUnit: "DAY" | "HOUR" } {
  const d = Math.round(delayDays ?? 0);
  return d > 0 ? { actionDelay: d, actionDelayUnit: "DAY" } : { actionDelay: 3, actionDelayUnit: "HOUR" };
}
const endNode = (): Record<string, unknown> => ({ nodeType: "END", actionDelay: 3, actionDelayUnit: "HOUR" });

// Fallback is shown when {{variables}} can't be resolved — strip tokens.
function fallbackOf(msg: string): string {
  const s = (msg || "").replace(/\{\{[^}]*\}\}/g, "").replace(/\s+/g, " ").trim();
  return s || "Hi";
}

function stepPayload(s: HeyreachSeqStep): Record<string, unknown> | undefined {
  const msg = (s.message || "").trim();
  switch (s.type) {
    case "MESSAGE":
    case "CONNECTION_REQUEST":
      return { messages: msg ? [msg] : [], fallbackMessage: fallbackOf(msg) };
    case "INMAIL":
      return { subject: s.subject || "", messages: msg ? [msg] : [], fallbackMessage: fallbackOf(msg) };
    default:
      return undefined;
  }
}

// Flat step list → HeyReach's branching PublicSequenceNodeDto tree.
// CONNECTION_REQUEST: accepted path = conditionalNode (continue), not-accepted = END.
// Other nodes: unconditionalNode = continue, conditionalNode = END. Leaves = END.
function buildSequence(steps: HeyreachSeqStep[], idx = 0): Record<string, unknown> {
  if (idx >= steps.length) return endNode();
  const s = steps[idx];
  const node: Record<string, unknown> = { nodeType: s.type, ...delayFields(s.delayDays) };
  const payload = stepPayload(s);
  if (payload) node.payload = payload;
  const next = buildSequence(steps, idx + 1);
  if (s.type === "CONNECTION_REQUEST") {
    node.conditionalNode = next;
    node.unconditionalNode = endNode();
  } else {
    node.unconditionalNode = next;
    node.conditionalNode = endNode();
  }
  return node;
}

export async function heyreachCreateCampaign(input: HeyreachCreateCampaignInput): Promise<{ campaignId?: number; id?: number } & Record<string, unknown>> {
  const body = {
    name: input.name,
    linkedInUserListId: input.linkedInUserListId,
    linkedInAccountIds: input.linkedInAccountIds,
    excludeContactedFromOtherCampaigns: input.excludeContactedFromOtherCampaigns ?? false,
    excludeHasOtherAccConversations: input.excludeHasOtherAccConversations ?? false,
    excludeContactedFromSenderInOtherCampaign: input.excludeContactedFromSenderInOtherCampaign ?? false,
    schedule: input.schedule ?? HEYREACH_DEFAULT_SCHEDULE,
    sequence: buildSequence(input.steps),
  };
  return hrWrite("/campaign/Create", body);
}

// Activate a DRAFT campaign (DRAFT → IN_PROGRESS). Resume does NOT work on DRAFT.
export async function heyreachStartCampaign(campaignId: number): Promise<unknown> {
  return hrWrite(`/campaign/StartCampaign?campaignId=${encodeURIComponent(String(campaignId))}`, {});
}

export type HeyreachLeadInput = { profileUrl: string; firstName?: string; lastName?: string };

// HeyReach silently drops leads whose profileUrl isn't a canonical
// https://www.linkedin.com/in/<slug> — normalize scheme, host, query, slash.
export function normalizeLinkedInProfileUrl(raw: string): string | null {
  let u = (raw || "").trim();
  if (!u) return null;
  u = u.split(/[?#]/)[0].replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, "");
  if (!/(^|\.)linkedin\.com\/in\/[^/]+/i.test(u)) return null;
  u = u.replace(/^https?:\/\/([a-z0-9-]+\.)?linkedin\.com/i, "https://www.linkedin.com");
  return u;
}

function capWord(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;
}

// HeyReach requires BOTH firstName and lastName to add a lead by URL (URL-only
// or first-only silently add nothing). Parse "First Last, <url>" lines, falling
// back to deriving the name from the profile slug when possible.
export function parseLeadLine(raw: string): HeyreachLeadInput | { error: "nourl" | "noname" } | null {
  const line = (raw || "").trim();
  if (!line) return null;
  const m = line.match(/(https?:\/\/)?(?:[a-z0-9-]+\.)?linkedin\.com\/in\/[^\s,;|]+/i);
  if (!m) return { error: "nourl" };
  const profileUrl = normalizeLinkedInProfileUrl(m[0]);
  if (!profileUrl) return { error: "nourl" };

  const rest = line.replace(m[0], " ").replace(/[,;|]+/g, " ").replace(/\s+/g, " ").trim();
  let first = "";
  let last = "";
  if (rest) {
    const p = rest.split(" ");
    first = p[0];
    last = p.slice(1).join(" ");
  }
  if (!first || !last) {
    const slug = decodeURIComponent(profileUrl.split("/in/")[1] || "");
    const tokens = slug
      .replace(/-[a-z0-9]{6,}$/i, "")
      .replace(/[-_.]+/g, " ")
      .replace(/\b\d+\b/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .filter(Boolean);
    if (!first && tokens[0]) first = capWord(tokens[0]);
    if (!last && tokens.length > 1) last = tokens.slice(1).map(capWord).join(" ");
  }
  if (!first || !last) return { error: "noname" };
  return { profileUrl, firstName: first, lastName: last };
}

// HeyReach's AddLeadsToListV2 accepts at most 100 leads per call, so send in
// batches of 100 and sum the counts. One failing batch doesn't lose the rest.
export async function heyreachAddLeadsToList(listId: number, leads: HeyreachLeadInput[]): Promise<{ addedLeadsCount: number; updatedLeadsCount: number; failedLeadsCount: number }> {
  const norm = leads
    .map((l) => ({ ...l, profileUrl: normalizeLinkedInProfileUrl(l.profileUrl) }))
    .filter((l): l is HeyreachLeadInput => !!l.profileUrl);
  const CHUNK = 100;
  const totals = { addedLeadsCount: 0, updatedLeadsCount: 0, failedLeadsCount: 0 };
  let anyOk = false;
  let lastError: unknown = null;
  for (let i = 0; i < norm.length; i += CHUNK) {
    const batch = norm.slice(i, i + CHUNK);
    try {
      const res = await hrWrite<{ addedLeadsCount?: number; updatedLeadsCount?: number; failedLeadsCount?: number }>("/list/AddLeadsToListV2", { listId, leads: batch });
      totals.addedLeadsCount += res?.addedLeadsCount || 0;
      totals.updatedLeadsCount += res?.updatedLeadsCount || 0;
      totals.failedLeadsCount += res?.failedLeadsCount || 0;
      anyOk = true;
    } catch (e) {
      lastError = e;
      totals.failedLeadsCount += batch.length;
    }
  }
  if (!anyOk && lastError) throw lastError;
  return totals;
}

export async function heyreachPauseCampaign(campaignId: number): Promise<unknown> {
  return hrWrite("/campaign/Pause", { campaignId });
}

export async function heyreachResumeCampaign(campaignId: number): Promise<unknown> {
  return hrWrite("/campaign/Resume", { campaignId });
}
