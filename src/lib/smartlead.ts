import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import SmartleadCache from "@/lib/models/smartlead-cache";
import InboxAttachment from "@/lib/models/inbox-attachment";
import { getRedis } from "@/lib/redis";

const BASE_URL = "https://server.smartlead.ai/api/v1";

export interface SmartleadCampaign {
  id: number;
  name: string;
  status: string;
  created_at?: string;
  updated_at?: string;
  start_date?: string | null;
  end_date?: string | null;
  track_settings?: unknown;
  scheduler_cron_value?: unknown;
}

export interface SmartleadAnalytics {
  campaign_id: number;
  campaign_name?: string;
  campaign_status?: string;
  sent_count: number;
  open_count: number;
  unique_open_count?: number;
  click_count: number;
  unique_click_count?: number;
  reply_count: number;
  unique_sent_count?: number;
  bounce_count: number;
  unsubscribed_count: number;
  total_count?: number;
}

export interface SmartleadCampaignWithAnalytics extends SmartleadAnalytics {
  name: string;
  status: string;
  created_at?: string;
  start_date?: string | null;
}

function apiKey(): string {
  const key = process.env.SMARTLEAD_API_KEY || "";
  if (!key) throw new Error("SMARTLEAD_API_KEY is not configured");
  return key;
}

type CacheEntry = { value: unknown; expiresAt: number };
const responseCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();

const DEFAULT_TTL_MS = 60_000;
const TTL_BY_PATH: Array<{ test: RegExp; ttl: number }> = [
  { test: /\/campaigns\/[^/]+\/leads\/[^/]+\/message-history$/, ttl: 2 * 60_000 },
  { test: /\/campaigns\/[^/]+\/sequences$/, ttl: 5 * 60_000 },
  { test: /\/campaigns\/[^/]+\/email-accounts$/, ttl: 5 * 60_000 },
  { test: /\/campaigns\/[^/]+\/schedule$/, ttl: 5 * 60_000 },
  { test: /\/campaigns\/[^/]+\/statistics/, ttl: 3 * 60_000 },
  { test: /\/campaigns\/[^/]+\/analytics$/, ttl: 60_000 },
  { test: /\/campaigns\/[^/]+\/analytics-by-date/, ttl: 5 * 60_000 },
  { test: /\/campaigns\/[^/]+\/leads/, ttl: 3 * 60_000 },
  { test: /\/campaigns\/[^/]+$/, ttl: 5 * 60_000 },
  { test: /\/campaigns$/, ttl: 2 * 60_000 },
  { test: /\/leads\/fetch-categories$/, ttl: 60 * 60_000 },
  { test: /\/leads\/[^/]+$/, ttl: 10 * 60_000 },
];

function ttlFor(path: string): number {
  for (const { test, ttl } of TTL_BY_PATH) if (test.test(path)) return ttl;
  return DEFAULT_TTL_MS;
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 220;
const rateTimestamps: number[] = [];
let globalCooldownUntil = 0;

export function getSmartleadCooldownRemainingMs(): number {
  return Math.max(0, globalCooldownUntil - Date.now());
}

export function isSmartleadRateLimited(): boolean {
  return globalCooldownUntil > Date.now();
}

export function smartleadUsageInWindow(): number {
  const now = Date.now();
  while (rateTimestamps.length > 0 && rateTimestamps[0] < now - RATE_WINDOW_MS) rateTimestamps.shift();
  return rateTimestamps.length;
}

function tripGlobalCooldown(durationMs: number, reason: string) {
  const until = Date.now() + durationMs;
  if (until > globalCooldownUntil) {
    globalCooldownUntil = until;
    console.warn(`[smartlead] global cooldown for ${Math.round(durationMs / 1000)}s (${reason})`);
  }
}

export class SmartleadRateLimitedError extends Error {
  retryAfterMs: number;
  constructor(retryAfterMs: number) {
    super(`Smartlead rate limited. Retry after ${Math.ceil(retryAfterMs / 1000)}s.`);
    this.name = "SmartleadRateLimitedError";
    this.retryAfterMs = retryAfterMs;
  }
}

const RATE_MAX_WAIT_MS = 1200;
// A user-initiated action (send reply, set category, create campaign, add leads)
// is allowed to WAIT patiently for rate budget instead of erroring out. It never
// holds a concurrency slot while waiting, so it can't freeze other requests.
const INTERACTIVE_MAX_WAIT_MS = 10_000;

const SHARED_RATE_KEY = "sl:rate:global";
const SHARED_RATE_LIMIT = 300;
let evalSeq = 0;
const SLIDING_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count < limit then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window + 5000)
  return {1, 0}
end
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local retry = 1000
if oldest[2] then retry = (tonumber(oldest[2]) + window) - now end
return {0, retry}
`;

async function sharedRateAcquire(): Promise<{ ok: boolean; retryMs: number } | null> {
  const r = getRedis();
  if (!r) return null;
  try {
    const now = Date.now();
    evalSeq = (evalSeq + 1) % 1_000_000;
    const member = `${now}:${evalSeq}`;
    const res = (await (r as unknown as { eval: (script: string, numKeys: number, ...args: string[]) => Promise<unknown> }).eval(
      SLIDING_LUA, 1, SHARED_RATE_KEY, String(now), String(RATE_WINDOW_MS), String(SHARED_RATE_LIMIT), member,
    )) as [number, number];
    return { ok: Number(res?.[0]) === 1, retryMs: Number(res?.[1]) || 0 };
  } catch {
    return null;
  }
}

export async function sharedRateCount(): Promise<number | null> {
  const r = getRedis();
  if (!r) return null;
  try {
    const now = Date.now();
    await (r as unknown as { zremrangebyscore: (k: string, min: number, max: number) => Promise<unknown> }).zremrangebyscore(SHARED_RATE_KEY, 0, now - RATE_WINDOW_MS);
    const n = await (r as unknown as { zcard: (k: string) => Promise<number> }).zcard(SHARED_RATE_KEY);
    return Number(n) || 0;
  } catch {
    return null;
  }
}

export function sharedRateLimit(): number { return SHARED_RATE_LIMIT; }

// Diagnostic: read Smartlead's own rate-limit headers from a single lightweight
// call (bypasses our limiter — one request only). Lets us confirm the real
// per-minute cap Smartlead enforces without probing/bursting the API.
export async function probeSmartleadRateHeaders(path = "/campaigns?offset=0&limit=1"): Promise<{ status: number; headers: Record<string, string>; bodySnippet: string }> {
  const key = apiKey();
  const sep = path.includes("?") ? "&" : "?";
  const url = `${BASE_URL}${path}${sep}api_key=${encodeURIComponent(key)}`;
  const res = await fetch(url, { cache: "no-store" });
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => { headers[k] = v; });
  const body = await res.text().catch(() => "");
  return { status: res.status, headers, bodySnippet: body.slice(0, 800) };
}

// Diagnostic: a BOUNDED burst probe to empirically find the 429 threshold when
// Smartlead exposes no rate headers. Fires `count` (capped) rapid requests and
// reports how many succeeded before the first 429. Bypasses our limiter on
// purpose. Superadmin-triggered only — it deliberately consumes budget.
export async function probeSmartleadBurst(count: number): Promise<{ sent: number; ok: number; first429At: number | null; retryAfter: number | null; sampleHeaders: Record<string, string> }> {
  const key = apiKey();
  const url = `${BASE_URL}/campaigns?offset=0&limit=1&api_key=${encodeURIComponent(key)}`;
  const n = Math.max(1, Math.min(count || 0, 260));
  let ok = 0;
  let first429At: number | null = null;
  let retryAfter: number | null = null;
  let sampleHeaders: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    const res = await fetch(url, { cache: "no-store" });
    if (i === 0) res.headers.forEach((v, k) => { sampleHeaders[k] = v; });
    if (res.status === 429) {
      if (first429At === null) { first429At = i + 1; retryAfter = Number(res.headers.get("Retry-After")) || null; sampleHeaders = {}; res.headers.forEach((v, k) => { sampleHeaders[k] = v; }); }
      await res.text().catch(() => "");
      break;
    }
    if (res.ok) ok++;
    await res.text().catch(() => "");
  }
  return { sent: ok + (first429At ? 1 : 0), ok, first429At, retryAfter, sampleHeaders };
}

async function waitForRateBudget(interactive = false) {
  // Background/read calls must NEVER hang a request: on an active cooldown or a
  // momentarily-full budget they fail fast so callers fall back to cached/stale
  // data (the webhook keeps data fresh). Interactive (user-initiated) calls
  // instead wait patiently up to INTERACTIVE_MAX_WAIT_MS so the action succeeds
  // rather than showing a rate-limit error — they never hold a concurrency slot
  // while waiting, so they can't freeze other requests.
  const deadline = Date.now() + (interactive ? INTERACTIVE_MAX_WAIT_MS : RATE_MAX_WAIT_MS);
  while (true) {
    const now = Date.now();
    if (globalCooldownUntil > now) {
      const remaining = globalCooldownUntil - now;
      if (!interactive) throw new SmartleadRateLimitedError(remaining);
      const wait = Math.min(remaining, 1000);
      if (now + wait > deadline) throw new SmartleadRateLimitedError(remaining);
      await sleep(wait);
      continue;
    }
    const shared = await sharedRateAcquire();
    if (shared) {
      if (shared.ok) { rateTimestamps.push(now); return; }
      const wait = Math.min((shared.retryMs || 500) + 50, interactive ? 1000 : 500);
      if (Date.now() + wait > deadline) throw new SmartleadRateLimitedError(shared.retryMs || 1000);
      await sleep(wait);
      continue;
    }
    while (rateTimestamps.length > 0 && rateTimestamps[0] < now - RATE_WINDOW_MS) rateTimestamps.shift();
    if (rateTimestamps.length < RATE_MAX) {
      rateTimestamps.push(now);
      return;
    }
    const until = (rateTimestamps[0] + RATE_WINDOW_MS) - now + 50;
    if (now + until > deadline) {
      throw new SmartleadRateLimitedError(until);
    }
    await sleep(Math.max(50, until));
  }
}

const MAX_CONCURRENCY = 6;
let inflightCount = 0;
const waiters: Array<() => void> = [];
async function acquireSlot() {
  if (inflightCount < MAX_CONCURRENCY) { inflightCount++; return; }
  await new Promise<void>((resolve) => waiters.push(resolve));
  inflightCount++;
}
function releaseSlot() {
  inflightCount--;
  const next = waiters.shift();
  if (next) next();
}

export async function mapLimited<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      try { results[idx] = await fn(items[idx]); }
      catch { results[idx] = undefined as unknown as R; }
    }
  }
  const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

const REFRESH_LOCK_MS = 30_000;

async function liveFetch<T>(path: string, opts?: { interactive?: boolean }): Promise<T> {
  const interactive = !!opts?.interactive;
  const key = apiKey();
  const sep = path.includes("?") ? "&" : "?";
  const url = `${BASE_URL}${path}${sep}api_key=${encodeURIComponent(key)}`;
  const deadline = Date.now() + INTERACTIVE_MAX_WAIT_MS;
  let attempt = 0;
  let lastError = "";
  while (attempt < 3) {
    await waitForRateBudget(interactive);
    await acquireSlot();
    let res: Response;
    try {
      res = await fetch(url, { cache: "no-store" });
    } finally {
      releaseSlot();
    }
    if (res.ok) return (await res.json()) as T;
    const body = await res.text().catch(() => "");
    lastError = `Smartlead ${res.status}: ${body.slice(0, 240) || res.statusText}`;
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("Retry-After")) || 0;
      const backoff = retryAfter > 0 ? retryAfter * 1000 : 10_000;
      const cooldown = Math.min(Math.max(backoff, 5_000), 60_000);
      tripGlobalCooldown(cooldown, `liveFetch ${path}`);
      // Background/read calls must NOT sleep-and-retry on the request path — that
      // is what froze the app. Throw immediately so cached/stale data is served
      // and the background refresh retries once the cooldown clears. Interactive
      // calls instead wait out the cooldown and retry so the user's action works.
      if (interactive && Date.now() < deadline) { await sleep(Math.min(cooldown, 1500)); continue; }
      throw new SmartleadRateLimitedError(cooldown);
    }
    throw new Error(lastError);
  }
  throw new Error(lastError || "Sending platform request failed");
}

async function persistToCache(path: string, data: unknown) {
  try {
    await connectDB();
    await SmartleadCache.updateOne(
      { path },
      { $set: { path, data, fetchedAt: new Date(), refreshingAt: null } },
      { upsert: true },
    );
  } catch {}
}

async function tryAcquireRefreshLock(path: string): Promise<boolean> {
  try {
    await connectDB();
    const cutoff = new Date(Date.now() - REFRESH_LOCK_MS);
    const res = await SmartleadCache.updateOne(
      { path, $or: [{ refreshingAt: null }, { refreshingAt: { $lt: cutoff } }] },
      { $set: { refreshingAt: new Date() } },
      { upsert: true },
    );
    return (res.upsertedCount || 0) > 0 || (res.modifiedCount || 0) > 0;
  } catch {
    return false;
  }
}

function setMemory(path: string, data: unknown, ttl: number) {
  responseCache.set(path, { value: data, expiresAt: Date.now() + ttl });
}

async function refreshInBackground<T>(path: string, ttl: number) {
  if (inFlight.has(path)) return;
  const locked = await tryAcquireRefreshLock(path);
  if (!locked) return;
  const p = (async () => {
    try {
      const data = await liveFetch<T>(path);
      setMemory(path, data, ttl);
      await persistToCache(path, data);
    } catch {
      // leave stale data in place
    } finally {
      inFlight.delete(path);
    }
  })();
  inFlight.set(path, p);
}

async function smartleadFetch<T>(path: string, opts?: { force?: boolean; interactive?: boolean }): Promise<T> {
  const ttl = ttlFor(path);
  const now = Date.now();

  // L1 hot memory
  if (!opts?.force) {
    const mem = responseCache.get(path);
    if (mem && mem.expiresAt > now) return mem.value as T;
    const pending = inFlight.get(path);
    if (pending) return pending as Promise<T>;
  }

  // L2 durable mongo
  let stored: { data: unknown; fetchedAt: Date } | null = null;
  try {
    await connectDB();
    stored = await SmartleadCache.findOne({ path }).lean<{ data: unknown; fetchedAt: Date }>();
  } catch {}

  if (!opts?.force && stored && (now - new Date(stored.fetchedAt).getTime()) < ttl) {
    setMemory(path, stored.data, ttl - (now - new Date(stored.fetchedAt).getTime()));
    return stored.data as T;
  }

  // Stale-while-revalidate: have something cached, just old — return it and refresh in background.
  if (!opts?.force && stored) {
    setMemory(path, stored.data, 30_000);
    void refreshInBackground<T>(path, ttl);
    return stored.data as T;
  }

  // Cold cache — must fetch.
  const exec = (async () => {
    try {
      const data = await liveFetch<T>(path, { interactive: opts?.interactive });
      setMemory(path, data, ttl);
      await persistToCache(path, data);
      return data;
    } catch (e) {
      // A forced read (editor surfaces) must never silently serve the pre-edit copy —
      // surface the error instead of masking it with stale cache.
      if (stored && !opts?.force) return stored.data as T;
      throw e;
    }
  })();
  inFlight.set(path, exec);
  try {
    return await exec;
  } finally {
    inFlight.delete(path);
  }
}

export interface SmartleadSequenceStep {
  id?: number;
  campaign_id?: number;
  seq_number?: number;
  seq_delay_details?: { delay_in_days?: number; delayInDays?: number } | null;
  subject?: string;
  email_body?: string;
  sequence_variants?: Array<{
    id?: number;
    variant_label?: string;
    subject?: string;
    email_body?: string;
  }>;
}

export interface SmartleadEmailAccount {
  id?: number;
  from_name?: string;
  from_email?: string;
  username?: string;
  smtp_host?: string;
  daily_sent_count?: number;
  is_smtp_success?: boolean;
  is_imap_success?: boolean;
  message_per_day?: number;
  created_at?: string;
  updated_at?: string;
  total_warmup_per_day?: number;
  daily_rampup?: number;
  reply_rate_percentage?: number;
  smtp_failure_reason?: string;
  imap_failure_reason?: string;
  // What the API actually returns for a broken connection. The *_reason spellings
  // above are never populated, so reading only those loses the vendor's message.
  smtp_failure_error?: string;
  imap_failure_error?: string;
  mailbox_issue?: string | null;
  is_blocked?: boolean;
  is_banned?: boolean;
  status?: string;
  warmup_details?: {
    id?: number;
    status?: string;
    daily_sent_count?: number;
    total_sent_count?: number;
    total_spam_count?: number;
    warmup_reputation?: string | number;
    start_date?: string | null;
    created_at?: string | null;
  } | null;
}

export async function fetchAllCampaigns(): Promise<SmartleadCampaign[]> {
  const data = await smartleadFetch<SmartleadCampaign[] | { campaigns: SmartleadCampaign[] }>("/campaigns");
  if (Array.isArray(data)) return data;
  if (data && Array.isArray((data as { campaigns: SmartleadCampaign[] }).campaigns)) {
    return (data as { campaigns: SmartleadCampaign[] }).campaigns;
  }
  return [];
}

export async function fetchCampaign(campaignId: string, opts?: { force?: boolean }): Promise<SmartleadCampaign> {
  return smartleadFetch<SmartleadCampaign>(`/campaigns/${encodeURIComponent(campaignId)}`, { force: opts?.force, interactive: opts?.force });
}

export async function fetchCampaignAnalytics(campaignId: string): Promise<SmartleadAnalytics> {
  return smartleadFetch<SmartleadAnalytics>(`/campaigns/${encodeURIComponent(campaignId)}/analytics`);
}

export interface SmartleadAnalyticsByDate {
  sent_count?: number;
  open_count?: number;
  unique_open_count?: number;
  click_count?: number;
  unique_click_count?: number;
  reply_count?: number;
  unique_reply_count?: number;
  bounce_count?: number;
  unsubscribed_count?: number;
  total_count?: number;
}

// The analytics-by-date endpoint returns a SINGLE aggregate object for one day
// but a PER-DAY ARRAY when the window spans multiple days. Normalize both into
// one aggregate: incremental counts are summed; total_count (running lead total)
// is taken as the max so a multi-day range doesn't multiply it.
function aggregateByDateRows(data: unknown): SmartleadAnalyticsByDate | null {
  const asRows = (d: unknown): Array<Record<string, unknown>> => {
    if (Array.isArray(d)) return d as Array<Record<string, unknown>>;
    if (d && typeof d === "object") {
      const o = d as Record<string, unknown>;
      if (Array.isArray(o.analytics)) return o.analytics as Array<Record<string, unknown>>;
      if (Array.isArray(o.data)) return o.data as Array<Record<string, unknown>>;
      if (o.analytics && typeof o.analytics === "object") return [o.analytics as Record<string, unknown>];
      return [o];
    }
    return [];
  };
  const rows = asRows(data);
  if (rows.length === 0) return null;
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const sumKeys: Array<keyof SmartleadAnalyticsByDate> = ["sent_count", "open_count", "unique_open_count", "click_count", "unique_click_count", "reply_count", "unique_reply_count", "bounce_count", "unsubscribed_count"];
  const agg: SmartleadAnalyticsByDate = {};
  for (const k of sumKeys) agg[k] = 0;
  for (const r of rows) {
    for (const k of sumKeys) agg[k] = (agg[k] || 0) + n(r[k as string]);
  }
  agg.total_count = Math.max(0, ...rows.map((r) => n(r.total_count)));
  return agg;
}

export async function fetchCampaignAnalyticsByDate(
  campaignId: string,
  startDate: string,
  endDate: string,
): Promise<SmartleadAnalyticsByDate | null> {
  const qs = `start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`;
  const path = `/campaigns/${encodeURIComponent(campaignId)}/analytics-by-date?${qs}`;
  try {
    const data = await smartleadFetch<unknown>(path);
    return aggregateByDateRows(data);
  } catch {
    return null;
  }
}

// The analytics-by-date endpoint caps the window (empirically ~30 days — a 90-day
// request comes back empty), so split any longer range into ≤30-day chunks and
// aggregate them into one window total.
export async function fetchCampaignAnalyticsRange(
  campaignId: string,
  startDate: string,
  endDate: string,
): Promise<SmartleadAnalyticsByDate | null> {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return fetchCampaignAnalyticsByDate(campaignId, startDate, endDate);
  }
  const CHUNK_DAYS = 30;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const chunks: Array<[string, string]> = [];
  let cur = new Date(start);
  while (cur <= end) {
    const chunkEnd = new Date(cur);
    chunkEnd.setUTCDate(chunkEnd.getUTCDate() + CHUNK_DAYS - 1);
    const e = chunkEnd > end ? end : chunkEnd;
    chunks.push([iso(cur), iso(e)]);
    cur = new Date(e);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  if (chunks.length === 1) return fetchCampaignAnalyticsByDate(campaignId, chunks[0][0], chunks[0][1]);
  const parts = await Promise.all(chunks.map(([s, e]) => fetchCampaignAnalyticsByDate(campaignId, s, e)));
  const rows = parts.filter((p): p is SmartleadAnalyticsByDate => !!p);
  if (rows.length === 0) return null;
  return aggregateByDateRows(rows);
}

/** One day of campaign activity, as the sending platform reports it. */
export type SmartleadDailyRow = {
  date: string; sent: number; opened: number; clicked: number; replied: number; bounced: number;
};

/**
 * Per-day analytics, kept per-day.
 *
 * fetchCampaignAnalyticsRange asks the same endpoint and then sums every row into one
 * total, which is what a date-range summary needs and exactly wrong for a chart. The
 * Analytics tab was therefore plotting a different source entirely — a bounded sample of
 * message history — so a campaign that had sent 460 emails drew two bars, and opened,
 * clicked and bounced never appeared per-day at all.
 *
 * The window is chunked the same way, because the endpoint still caps at ~30 days.
 */
export async function fetchCampaignDailyAnalytics(
  campaignId: string,
  startDate: string,
  endDate: string,
): Promise<SmartleadDailyRow[]> {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];

  const CHUNK_DAYS = 30;
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const chunks: Array<[string, string]> = [];
  let cur = new Date(start);
  while (cur <= end) {
    const chunkEnd = new Date(cur);
    chunkEnd.setUTCDate(chunkEnd.getUTCDate() + CHUNK_DAYS - 1);
    const e = chunkEnd > end ? end : chunkEnd;
    chunks.push([iso(cur), iso(e)]);
    cur = new Date(e);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const byDate = new Map<string, SmartleadDailyRow>();

  const pages = await Promise.all(chunks.map(async ([sd, ed]) => {
    const qs = `start_date=${encodeURIComponent(sd)}&end_date=${encodeURIComponent(ed)}`;
    try {
      return await smartleadFetch<unknown>(`/campaigns/${encodeURIComponent(campaignId)}/analytics-by-date?${qs}`);
    } catch { return null; }
  }));

  for (const data of pages) {
    if (!data) continue;
    const rows: Array<Record<string, unknown>> = Array.isArray(data)
      ? (data as Array<Record<string, unknown>>)
      : (() => {
          const o = data as Record<string, unknown>;
          if (Array.isArray(o?.analytics)) return o.analytics as Array<Record<string, unknown>>;
          if (Array.isArray(o?.data)) return o.data as Array<Record<string, unknown>>;
          return [];
        })();

    for (const r of rows) {
      // The date key is not consistently named across responses, so accept the ones seen.
      const raw = String(r.date ?? r.day ?? r.sent_date ?? r.created_at ?? "");
      const date = raw ? raw.slice(0, 10) : "";
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const prev = byDate.get(date) || { date, sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0 };
      byDate.set(date, {
        date,
        sent: prev.sent + n(r.sent_count),
        // Unique counts are what the campaign card and the totals report, so the chart
        // uses them too — otherwise one lead opening twice lifts the bar above sent.
        opened: prev.opened + n(r.unique_open_count ?? r.open_count),
        clicked: prev.clicked + n(r.unique_click_count ?? r.click_count),
        replied: prev.replied + n(r.unique_reply_count ?? r.reply_count),
        bounced: prev.bounced + n(r.bounce_count),
      });
    }
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchCampaignSequences(campaignId: string, opts?: { force?: boolean }): Promise<SmartleadSequenceStep[]> {
  const data = await smartleadFetch<SmartleadSequenceStep[] | { sequences: SmartleadSequenceStep[] }>(`/campaigns/${encodeURIComponent(campaignId)}/sequences`, { force: opts?.force, interactive: opts?.force });
  if (Array.isArray(data)) return data;
  if (data && Array.isArray((data as { sequences: SmartleadSequenceStep[] }).sequences)) {
    return (data as { sequences: SmartleadSequenceStep[] }).sequences;
  }
  return [];
}

export async function fetchCampaignEmailAccounts(campaignId: string): Promise<SmartleadEmailAccount[]> {
  const data = await smartleadFetch<SmartleadEmailAccount[] | { email_accounts: SmartleadEmailAccount[] }>(`/campaigns/${encodeURIComponent(campaignId)}/email-accounts`);
  if (Array.isArray(data)) return data;
  if (data && Array.isArray((data as { email_accounts: SmartleadEmailAccount[] }).email_accounts)) {
    return (data as { email_accounts: SmartleadEmailAccount[] }).email_accounts;
  }
  return [];
}

const ALL_ACCOUNTS_PATH = "/_meta/all-email-accounts";
const ALL_ACCOUNTS_TTL_MS = 10 * 60_000;
const ALL_ACCOUNTS_MAX_PAGES = 8;
const ALL_ACCOUNTS_PAGE_SIZE = 100;
const ALL_ACCOUNTS_DEADLINE_MS = 12_000;

async function fetchEmailAccountsPage(offset: number): Promise<SmartleadEmailAccount[]> {
  // Patient/interactive: this feeds the Choose-Sender-Accounts picker, so wait out
  // a transient rate limit instead of failing fast (which returned an empty list).
  const data = await liveFetch<SmartleadEmailAccount[] | { email_accounts: SmartleadEmailAccount[] }>(
    `/email-accounts/?limit=${ALL_ACCOUNTS_PAGE_SIZE}&offset=${offset}`,
    { interactive: true },
  ).catch(() => [] as SmartleadEmailAccount[]);
  if (Array.isArray(data)) return data;
  if (data && Array.isArray((data as { email_accounts: SmartleadEmailAccount[] }).email_accounts)) {
    return (data as { email_accounts: SmartleadEmailAccount[] }).email_accounts;
  }
  return [];
}

async function refreshAllEmailAccounts(): Promise<SmartleadEmailAccount[]> {
  const out: SmartleadEmailAccount[] = [];
  const first = await fetchEmailAccountsPage(0);
  out.push(...first);
  // Publish the first page immediately so callers that hit the deadline still get
  // real accounts — but only if we actually got some (an empty result is almost
  // always a transient rate-limit/error, not "0 mailboxes"; caching it would hide
  // every sender for the full TTL).
  if (out.length > 0) setMemory(ALL_ACCOUNTS_PATH, [...out], 30_000);
  if (first.length >= ALL_ACCOUNTS_PAGE_SIZE) {
    const offsets: number[] = [];
    for (let i = 1; i < ALL_ACCOUNTS_MAX_PAGES; i++) offsets.push(i * ALL_ACCOUNTS_PAGE_SIZE);
    const pages = await mapLimited(offsets, (off) => fetchEmailAccountsPage(off));
    let stop = false;
    for (const page of pages) {
      if (stop || !page || page.length === 0) { stop = true; continue; }
      out.push(...page);
      if (page.length < ALL_ACCOUNTS_PAGE_SIZE) stop = true;
    }
  }
  // Never persist an empty list — keep retrying instead of hiding all mailboxes.
  if (out.length > 0) {
    setMemory(ALL_ACCOUNTS_PATH, out, ALL_ACCOUNTS_TTL_MS);
    await persistToCache(ALL_ACCOUNTS_PATH, out);
  }
  return out;
}

export async function fetchAllEmailAccounts(opts?: { force?: boolean }): Promise<SmartleadEmailAccount[]> {
  const now = Date.now();
  if (opts?.force) {
    responseCache.delete(ALL_ACCOUNTS_PATH);
    inFlight.delete(ALL_ACCOUNTS_PATH);
    const refresh = refreshAllEmailAccounts().finally(() => inFlight.delete(ALL_ACCOUNTS_PATH));
    inFlight.set(ALL_ACCOUNTS_PATH, refresh);
    const deadline = new Promise<SmartleadEmailAccount[]>((resolve) => {
      setTimeout(() => resolve((responseCache.get(ALL_ACCOUNTS_PATH)?.value as SmartleadEmailAccount[]) || []), ALL_ACCOUNTS_DEADLINE_MS * 2);
    });
    return Promise.race([refresh, deadline]);
  }
  const mem = responseCache.get(ALL_ACCOUNTS_PATH);
  // Treat an empty cached value as a miss — a prior transient failure must not
  // hide every mailbox for the whole TTL.
  if (mem && mem.expiresAt > now && (mem.value as SmartleadEmailAccount[])?.length > 0) return mem.value as SmartleadEmailAccount[];

  let stored: { data: unknown; fetchedAt: Date } | null = null;
  try {
    await connectDB();
    stored = await SmartleadCache.findOne({ path: ALL_ACCOUNTS_PATH }).lean<{ data: unknown; fetchedAt: Date }>();
  } catch {}

  if (stored && Array.isArray(stored.data) && stored.data.length > 0 && (now - new Date(stored.fetchedAt).getTime()) < ALL_ACCOUNTS_TTL_MS) {
    setMemory(ALL_ACCOUNTS_PATH, stored.data, ALL_ACCOUNTS_TTL_MS - (now - new Date(stored.fetchedAt).getTime()));
    return stored.data as SmartleadEmailAccount[];
  }

  if (stored) {
    setMemory(ALL_ACCOUNTS_PATH, stored.data, 30_000);
    if (!inFlight.has(ALL_ACCOUNTS_PATH)) {
      const p = refreshAllEmailAccounts().finally(() => inFlight.delete(ALL_ACCOUNTS_PATH));
      inFlight.set(ALL_ACCOUNTS_PATH, p);
    }
    return stored.data as SmartleadEmailAccount[];
  }

  const existing = inFlight.get(ALL_ACCOUNTS_PATH) as Promise<SmartleadEmailAccount[]> | undefined;
  const refresh = existing ?? (() => {
    const p = refreshAllEmailAccounts().finally(() => inFlight.delete(ALL_ACCOUNTS_PATH));
    inFlight.set(ALL_ACCOUNTS_PATH, p);
    return p;
  })();
  const deadline = new Promise<SmartleadEmailAccount[]>((resolve) => {
    setTimeout(() => resolve((responseCache.get(ALL_ACCOUNTS_PATH)?.value as SmartleadEmailAccount[]) || []), ALL_ACCOUNTS_DEADLINE_MS);
  });
  return Promise.race([refresh, deadline]);
}

export interface SmartleadCampaignSchedule {
  timezone?: string;
  days_of_the_week?: number[];
  start_hour?: string;
  end_hour?: string;
  min_time_btw_emails?: number;
  max_new_leads_per_day?: number;
  schedule_start_time?: string;
}

export async function fetchCampaignSchedule(campaignId: string, opts?: { force?: boolean }): Promise<SmartleadCampaignSchedule | null> {
  // Smartlead has NO working GET `/campaigns/{id}/schedule` endpoint (it returns
  // null), so a saved schedule looked "lost" on reopen. The schedule actually lives
  // ON the campaign object: `scheduler_cron_value` (tz/days/startHour/endHour) plus
  // `min_time_btwn_emails` and `max_leads_per_day`. Derive it from there.
  try {
    const raw = await smartleadFetch<SmartleadCampaignSchedule>(`/campaigns/${encodeURIComponent(campaignId)}/schedule`, { force: opts?.force, interactive: opts?.force });
    if (raw && (raw.start_hour || (raw.days_of_the_week && raw.days_of_the_week.length) || raw.timezone)) return raw;
  } catch { /* fall through to campaign-object derivation */ }

  try {
    const camp = await fetchCampaign(campaignId, { force: opts?.force }) as unknown as Record<string, unknown>;
    if (!camp) return null;
    let cron: Record<string, unknown> = {};
    const rawCron = camp.scheduler_cron_value;
    if (rawCron && typeof rawCron === "object") cron = rawCron as Record<string, unknown>;
    else if (typeof rawCron === "string" && rawCron.trim()) { try { cron = JSON.parse(rawCron) as Record<string, unknown>; } catch { cron = {}; } }

    const days = Array.isArray(cron.days) ? (cron.days as unknown[]).map((d) => Number(d)).filter((n) => Number.isFinite(n)) : undefined;
    const startHour = (cron.startHour ?? cron.start_hour) as string | undefined;
    const endHour = (cron.endHour ?? cron.end_hour) as string | undefined;
    const tz = (cron.tz ?? camp.send_time_zone ?? camp.timezone) as string | undefined;
    const minGap = camp.min_time_btwn_emails ?? camp.min_time_btw_emails;
    const maxLeads = camp.max_leads_per_day ?? camp.max_new_leads_per_day;

    const startTime = (camp.schedule_start_time ?? camp.scheduled_start_time ?? cron.startTime) as string | undefined;
    const sched: SmartleadCampaignSchedule = {
      timezone: tz ? String(tz) : undefined,
      days_of_the_week: days,
      start_hour: startHour ? String(startHour) : undefined,
      end_hour: endHour ? String(endHour) : undefined,
      min_time_btw_emails: minGap != null ? Number(minGap) : undefined,
      max_new_leads_per_day: maxLeads != null ? Number(maxLeads) : undefined,
      schedule_start_time: startTime ? String(startTime) : undefined,
    };
    // Only return if we actually derived something meaningful.
    if (sched.start_hour || sched.end_hour || (sched.days_of_the_week && sched.days_of_the_week.length) || sched.timezone || sched.min_time_btw_emails != null || sched.max_new_leads_per_day != null) {
      return sched;
    }
    return null;
  } catch {
    return null;
  }
}

export interface SmartleadLeadRow {
  lead?: {
    id?: number;
    first_name?: string;
    last_name?: string;
    email?: string;
    company_name?: string;
    job_title?: string;
    phone_number?: string;
  };
  campaign_lead_map?: {
    id?: number;
    status?: string;
    created_at?: string;
    last_replied_at?: string | null;
    total_replied_count?: number;
    lead_category_id?: number | null;
  };
  // Some Smartlead responses inline these:
  last_replied_at?: string | null;
  total_replied_count?: number;
  lead_category_id?: number | null;
}

export interface SmartleadLeadsResponse {
  total_leads?: number;
  data?: SmartleadLeadRow[];
}

export async function fetchCampaignLeads(campaignId: string, opts: { limit?: number; offset?: number; force?: boolean } = {}): Promise<SmartleadLeadsResponse> {
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;
  const path = `/campaigns/${encodeURIComponent(campaignId)}/leads?limit=${limit}&offset=${offset}`;
  return smartleadFetch<SmartleadLeadsResponse>(path, { force: !!opts.force });
}

// Single-lead lookup that includes the campaign_lead_map (which holds the
// current category id + status). Used by the inbox to pull the latest
// category from Smartlead when the user opens a thread. Tries multiple
// strategies because Smartlead's per-lead endpoint isn't reliable across
// all account tiers.
const strategyAUnavailable = new Set<string>();

export async function fetchLeadInCampaign(campaignId: string, leadId: string, opts?: { force?: boolean }): Promise<SmartleadLeadRow | null> {
  const numericLeadId = Number(leadId);

  // Strategy A: direct GET /campaigns/{id}/leads/{leadId}. Not available on
  // every Smartlead tier — once we see a 404 for a campaign we skip retrying.
  if (!strategyAUnavailable.has(campaignId)) {
    try {
      const path = `/campaigns/${encodeURIComponent(campaignId)}/leads/${encodeURIComponent(leadId)}`;
      const data = await smartleadFetch<SmartleadLeadRow | { data?: SmartleadLeadRow }>(path, opts);
      const row = (data && typeof data === "object" && "data" in data && data.data
        ? (data.data as SmartleadLeadRow)
        : (data as SmartleadLeadRow));
      if (row && (row.lead?.id || row.lead?.email || row.campaign_lead_map)) {
        console.log(`[fetchLeadInCampaign] direct hit for lead=${leadId} campaign=${campaignId}, catId=${row.campaign_lead_map?.lead_category_id ?? row.lead_category_id ?? null}`);
        return row;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("404") || msg.toLowerCase().includes("cannot get")) {
        strategyAUnavailable.add(campaignId);
        console.log(`[fetchLeadInCampaign] direct endpoint unavailable for campaign=${campaignId} (404), will skip for this session`);
      } else {
        console.log(`[fetchLeadInCampaign] direct endpoint failed for lead=${leadId} campaign=${campaignId}: ${msg.slice(0, 200)}`);
      }
    }
  }

  // Strategy B: fetch the lead's email, then ask the campaign-leads endpoint
  // with an email filter (cheap if Smartlead supports it; falls through if not).
  let email = "";
  try {
    const lead = await fetchLead(leadId);
    email = lead?.email || "";
  } catch {}

  if (email) {
    try {
      const path = `/campaigns/${encodeURIComponent(campaignId)}/leads?email=${encodeURIComponent(email)}&limit=10`;
      const resp = await smartleadFetch<SmartleadLeadsResponse>(path, opts);
      const match = (resp?.data || []).find((r) => Number(r.lead?.id) === numericLeadId)
        || (resp?.data || [])[0];
      if (match) {
        console.log(`[fetchLeadInCampaign] email-filter hit for lead=${leadId} via ${email}, catId=${match.campaign_lead_map?.lead_category_id ?? match.lead_category_id ?? null}`);
        return match;
      }
    } catch (e) {
      console.log(`[fetchLeadInCampaign] email-filter failed for lead=${leadId}:`, e instanceof Error ? e.message : e);
    }
  }

  // Strategy C: paginate campaign leads and find by ID. Last resort — tightly
  // bounded (3 pages / 300 leads) so a category refresh can never fan out into
  // dozens of Smartlead calls. Categories also arrive via the webhook, so this
  // best-effort lookup does not need to scan the whole campaign.
  try {
    for (let page = 0; page < 3; page++) {
      const resp = await fetchCampaignLeads(campaignId, { limit: 100, offset: page * 100, force: !!opts?.force });
      const rows = resp.data || [];
      if (rows.length === 0) break;
      const match = rows.find((r) => Number(r.lead?.id) === numericLeadId);
      if (match) {
        console.log(`[fetchLeadInCampaign] paginate hit for lead=${leadId} on page ${page}, catId=${match.campaign_lead_map?.lead_category_id ?? match.lead_category_id ?? null}`);
        return match;
      }
      if (rows.length < 100) break;
    }
  } catch (e) {
    console.log(`[fetchLeadInCampaign] paginate failed for lead=${leadId}:`, e instanceof Error ? e.message : e);
  }

  console.warn(`[fetchLeadInCampaign] no row found for lead=${leadId} campaign=${campaignId} after all strategies`);
  return null;
}

export interface SmartleadCampaignStatRow {
  stats_id?: string;
  lead_id?: number | string;
  campaign_id?: number;
  lead_email?: string;
  lead_name?: string;
  lead_first_name?: string;
  lead_last_name?: string;
  lead_company?: string;
  sequence_number?: number;
  email_subject?: string;
  email_body?: string;
  sent_time?: string | null;
  open_time?: string | null;
  click_time?: string | null;
  reply_time?: string | null;
  is_unsubscribed?: boolean;
  is_bounced?: boolean;
}

export interface SmartleadCampaignStatsResponse {
  total_stats?: string | number;
  data?: SmartleadCampaignStatRow[];
}

export async function fetchCampaignStatistics(campaignId: string, opts: { limit?: number; offset?: number } = {}): Promise<SmartleadCampaignStatsResponse> {
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;
  return smartleadFetch<SmartleadCampaignStatsResponse>(`/campaigns/${encodeURIComponent(campaignId)}/statistics?limit=${limit}&offset=${offset}`);
}

export interface SmartleadMessageHistoryItem {
  message_id?: string;
  stats_id?: string;
  type?: string;
  time?: string;
  subject?: string;
  email_body?: string;
  email_seq_number?: number;
  from?: string;
  to?: string;
  open_count?: number;
  click_count?: number;
}

export async function fetchLeadMessageHistory(campaignId: string, leadId: string, opts?: { force?: boolean; interactive?: boolean }): Promise<SmartleadMessageHistoryItem[]> {
  const data = await smartleadFetch<SmartleadMessageHistoryItem[] | { history?: SmartleadMessageHistoryItem[] }>(
    `/campaigns/${encodeURIComponent(campaignId)}/leads/${encodeURIComponent(leadId)}/message-history`,
    opts,
  );
  if (Array.isArray(data)) return data;
  if (data && Array.isArray((data as { history: SmartleadMessageHistoryItem[] }).history)) {
    return (data as { history: SmartleadMessageHistoryItem[] }).history;
  }
  return [];
}

export async function invalidateSmartleadCache(pathPrefix?: string): Promise<number> {
  await connectDB();
  // Clear the in-memory L1 cache too, otherwise the same instance keeps serving
  // stale data (e.g. old assigned sender accounts) until the memory TTL expires.
  for (const path of Array.from(responseCache.keys())) {
    if (!pathPrefix || path.startsWith(pathPrefix)) { responseCache.delete(path); inFlight.delete(path); }
  }
  const filter = pathPrefix ? { path: { $regex: `^${pathPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` } } : {};
  const r = await SmartleadCache.deleteMany(filter);
  return r.deletedCount || 0;
}

export interface SmartleadLeadCategory {
  id?: number;
  name?: string;
  description?: string;
}

type ClearPayload = { method: "POST" | "DELETE"; body: string };
const CLEAR_PAYLOADS: ClearPayload[] = [
  { method: "POST", body: JSON.stringify({ category_id: null }) },
  { method: "POST", body: JSON.stringify({ category_id: 0 }) },
  { method: "POST", body: JSON.stringify({}) },
  { method: "DELETE", body: "" },
];
let knownClearPayload: ClearPayload | null = null;

export async function updateLeadCategory(campaignId: string, leadId: string, categoryId: number | null, opts?: { failFast?: boolean }): Promise<void> {
  if (opts?.failFast) {
    const remaining = getSmartleadCooldownRemainingMs();
    if (remaining > 0) throw new SmartleadRateLimitedError(remaining);
  }

  const key = apiKey();
  const url = `${BASE_URL}/campaigns/${encodeURIComponent(campaignId)}/leads/${encodeURIComponent(leadId)}/category?api_key=${encodeURIComponent(key)}`;

  const payloads: ClearPayload[] = categoryId === null
    ? (knownClearPayload ? [knownClearPayload] : CLEAR_PAYLOADS)
    : [{ method: "POST", body: JSON.stringify({ category_id: categoryId }) }];

  let lastError = "";
  for (const p of payloads) {
    await waitForRateBudget();
    await acquireSlot();
    let res: Response;
    try {
      res = await fetch(url, {
        method: p.method,
        headers: p.body ? { "Content-Type": "application/json" } : undefined,
        cache: "no-store",
        body: p.body || undefined,
      });
    } finally {
      releaseSlot();
    }
    if (res.ok) {
      lastError = "";
      if (categoryId === null && !knownClearPayload) {
        knownClearPayload = p;
        console.log(`[updateLeadCategory] learned clear payload: ${p.method} ${p.body || "<empty>"}`);
      }
      break;
    }
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("Retry-After")) || 0;
      const cooldown = Math.min(Math.max(retryAfter * 1000 || 10_000, 5_000), 60_000);
      tripGlobalCooldown(cooldown, "updateLeadCategory 429");
      throw new SmartleadRateLimitedError(cooldown);
    }
    const body = await res.text().catch(() => "");
    lastError = `Smartlead ${res.status} (${p.method} ${p.body || "<empty>"}): ${body.slice(0, 200) || res.statusText}`;
    console.warn(`[updateLeadCategory] ${lastError}`);
    if (res.status < 400 || res.status >= 500) break;
  }
  if (lastError) throw new Error(lastError);

  const leadPaths = [
    `/campaigns/${encodeURIComponent(campaignId)}/leads/${encodeURIComponent(leadId)}`,
    `/leads/${encodeURIComponent(leadId)}`,
  ];
  for (const path of leadPaths) {
    responseCache.delete(path);
    inFlight.delete(path);
  }
  const campaignLeadsPrefix = `/campaigns/${encodeURIComponent(campaignId)}/leads`;
  for (const path of Array.from(responseCache.keys())) {
    if (path.startsWith(campaignLeadsPrefix)) {
      responseCache.delete(path);
      inFlight.delete(path);
    }
  }
  void invalidateSmartleadCache(campaignLeadsPrefix).catch(() => undefined);
}

export interface SmartleadLead {
  id?: number;
  first_name?: string;
  last_name?: string;
  email?: string;
  company_name?: string;
  job_title?: string;
  phone_number?: string;
  website?: string;
  location?: string;
  linkedin_profile?: string;
}

export async function fetchLead(leadId: string): Promise<SmartleadLead | null> {
  try {
    return await smartleadFetch<SmartleadLead>(`/leads/${encodeURIComponent(leadId)}`);
  } catch {
    return null;
  }
}

// Global lead lookup by email — Smartlead's `GET /leads/?email=` returns the lead
// record (with its global id) regardless of which campaign it's in. Used to recover
// a reply whose thread was never created (webhook missed it AND the lead sat beyond
// the master-sync page cap). Forced/interactive so it never serves a stale null.
export async function fetchLeadByEmail(email: string): Promise<{ id: number; first_name?: string; last_name?: string; email?: string } | null> {
  const e = (email || "").trim();
  if (!e) return null;
  try {
    const data = await smartleadFetch<unknown>(`/leads/?email=${encodeURIComponent(e)}`, { force: true, interactive: true });
    const obj = Array.isArray(data) ? (data[0] as Record<string, unknown>) : (data as Record<string, unknown> | null);
    if (!obj) return null;
    const idRaw = obj.id ?? obj.lead_id ?? (obj.lead as Record<string, unknown> | undefined)?.id;
    const id = Number(idRaw);
    if (!Number.isFinite(id) || id <= 0) return null;
    const lead = (obj.lead as Record<string, unknown> | undefined) || obj;
    return { id, first_name: String(lead.first_name || ""), last_name: String(lead.last_name || ""), email: String(lead.email || e) };
  } catch {
    return null;
  }
}

export async function fetchLeadCategories(): Promise<SmartleadLeadCategory[]> {
  try {
    const data = await smartleadFetch<SmartleadLeadCategory[] | { categories?: SmartleadLeadCategory[] }>(`/leads/fetch-categories`);
    if (Array.isArray(data)) return data;
    if (data && Array.isArray((data as { categories: SmartleadLeadCategory[] }).categories)) {
      return (data as { categories: SmartleadLeadCategory[] }).categories;
    }
    return [];
  } catch {
    return [];
  }
}

export async function fetchCampaignWithAnalytics(campaignId: string): Promise<SmartleadCampaignWithAnalytics | null> {
  try {
    const [meta, stats] = await Promise.all([
      fetchCampaign(campaignId),
      fetchCampaignAnalytics(campaignId),
    ]);
    return {
      ...stats,
      campaign_id: Number(campaignId),
      name: meta.name || stats.campaign_name || `Campaign ${campaignId}`,
      status: meta.status || stats.campaign_status || "unknown",
      created_at: meta.created_at,
      start_date: meta.start_date,
    };
  } catch {
    return null;
  }
}

function n(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const parsed = Number(v);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

// Categories whose names suggest a positive outcome (interested, meeting,
// qualified, etc). Matched against Smartlead's configured category names.
const POSITIVE_CATEGORY_RE = /interest|meet|qualif|positiv|book/i;

type ReplyMetrics = { uniqueReplyCount: number; positiveReplyCount: number };
const replyMetricsCache = new Map<string, { fetchedAt: number; data: ReplyMetrics }>();
const replyMetricsInFlight = new Map<string, Promise<ReplyMetrics>>();
const REPLY_METRICS_TTL_MS = 10 * 60_000;
const REPLY_METRICS_DEADLINE_MS = 6_000;
const REPLY_METRICS_MAX_PAGES = 50;
const REPLY_METRICS_PATH_PREFIX = "/_meta/reply-metrics/";

async function computeReplyMetrics(campaignId: string): Promise<ReplyMetrics> {
  const key = String(campaignId);
  const categories = await fetchLeadCategories().catch(() => []);
  const positiveCategoryIds = new Set<number>();
  for (const c of categories) {
    if (c.id != null && c.name && POSITIVE_CATEGORY_RE.test(c.name)) {
      positiveCategoryIds.add(Number(c.id));
    }
  }

  const REPLIED_STATUSES = new Set(["REPLIED", "INTERESTED", "NOT_INTERESTED", "MEETING_BOOKED", "MEETING_COMPLETED", "OUT_OF_OFFICE", "WRONG_PERSON", "DO_NOT_CONTACT"]);
  const LIMIT = 100;

  let unique = 0;
  let positive = 0;
  for (let page = 0; page < REPLY_METRICS_MAX_PAGES; page++) {
    let resp;
    try {
      resp = await fetchCampaignLeads(key, { limit: LIMIT, offset: page * LIMIT });
    } catch {
      break;
    }
    const rows = resp.data || [];
    if (rows.length === 0) break;
    for (const row of rows) {
      const map = (row.campaign_lead_map || {}) as Record<string, unknown>;
      const r = row as Record<string, unknown>;
      const status = String(map.status || r.status || "").toUpperCase();
      const replyTimestamp = map.last_replied_at ?? r.last_replied_at;
      const isReply = REPLIED_STATUSES.has(status) || replyTimestamp != null;
      if (isReply) unique++;
      const catId = map.lead_category_id ?? r.lead_category_id;
      if (catId != null && positiveCategoryIds.has(Number(catId))) positive++;
    }
    if (rows.length < LIMIT) break;
  }

  const data: ReplyMetrics = { uniqueReplyCount: unique, positiveReplyCount: positive };
  replyMetricsCache.set(key, { fetchedAt: Date.now(), data });
  await persistToCache(REPLY_METRICS_PATH_PREFIX + key, data);
  return data;
}

function refreshReplyMetrics(campaignId: string): Promise<ReplyMetrics> {
  const key = String(campaignId);
  const existing = replyMetricsInFlight.get(key);
  if (existing) return existing;
  const p = computeReplyMetrics(key).finally(() => replyMetricsInFlight.delete(key));
  replyMetricsInFlight.set(key, p);
  return p;
}

export async function getCampaignReplyMetrics(campaignId: string, opts?: { force?: boolean }): Promise<ReplyMetrics> {
  const key = String(campaignId);
  const now = Date.now();
  const mem = replyMetricsCache.get(key);
  if (mem && !opts?.force && now - mem.fetchedAt < REPLY_METRICS_TTL_MS) return mem.data;

  let stored: { data: unknown; fetchedAt: Date } | null = null;
  try {
    await connectDB();
    stored = await SmartleadCache.findOne({ path: REPLY_METRICS_PATH_PREFIX + key }).lean<{ data: unknown; fetchedAt: Date }>();
  } catch {}

  if (!opts?.force && stored && (now - new Date(stored.fetchedAt).getTime()) < REPLY_METRICS_TTL_MS) {
    const data = stored.data as ReplyMetrics;
    replyMetricsCache.set(key, { fetchedAt: new Date(stored.fetchedAt).getTime(), data });
    return data;
  }

  if (!opts?.force && stored) {
    const data = stored.data as ReplyMetrics;
    replyMetricsCache.set(key, { fetchedAt: now - REPLY_METRICS_TTL_MS + 30_000, data });
    void refreshReplyMetrics(key);
    return data;
  }

  const refresh = refreshReplyMetrics(key);
  const deadline = new Promise<ReplyMetrics>((resolve) => {
    setTimeout(() => resolve({ uniqueReplyCount: 0, positiveReplyCount: 0 }), REPLY_METRICS_DEADLINE_MS);
  });
  return Promise.race([refresh, deadline]);
}

export function aggregateAnalytics(rows: SmartleadAnalytics[]) {
  const totals = rows.reduce(
    (acc, r) => {
      acc.sent += n(r.sent_count);
      acc.opens += n(r.unique_open_count ?? r.open_count);
      acc.replies += n(r.reply_count);
      acc.clicks += n(r.unique_click_count ?? r.click_count);
      acc.bounces += n(r.bounce_count);
      acc.unsubscribes += n(r.unsubscribed_count);
      return acc;
    },
    { sent: 0, opens: 0, replies: 0, clicks: 0, bounces: 0, unsubscribes: 0 },
  );
  const safePct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);
  return {
    ...totals,
    openRate: safePct(totals.opens, totals.sent),
    replyRate: safePct(totals.replies, totals.sent),
    clickRate: safePct(totals.clicks, totals.sent),
    bounceRate: safePct(totals.bounces, totals.sent),
    unsubscribeRate: safePct(totals.unsubscribes, totals.sent),
  };
}

async function smartleadPost<T>(path: string, body: unknown, opts?: { interactive?: boolean; method?: "POST" | "DELETE" | "PUT" }): Promise<T> {
  // Mutations (reply, add leads, create/edit campaign, set status/category) are
  // user-initiated, so they default to patient mode: wait out rate budget and
  // retry a 429 instead of surfacing a rate-limit error to the user.
  const interactive = opts?.interactive !== false;
  const method = opts?.method || "POST";
  const key = apiKey();
  const sep = path.includes("?") ? "&" : "?";
  const url = `${BASE_URL}${path}${sep}api_key=${encodeURIComponent(key)}`;
  const deadline = Date.now() + INTERACTIVE_MAX_WAIT_MS;
  while (true) {
    await waitForRateBudget(interactive);
    await acquireSlot();
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      });
    } finally {
      releaseSlot();
    }
    if (res.ok) {
      const text = await res.text();
      if (!text) return undefined as unknown as T;
      try { return JSON.parse(text) as T; } catch { return text as unknown as T; }
    }
    const text = await res.text().catch(() => "");
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("Retry-After")) || 0;
      const cooldown = Math.min(Math.max(retryAfter * 1000 || 10_000, 5_000), 60_000);
      tripGlobalCooldown(cooldown, `POST ${path} 429`);
      if (interactive && Date.now() < deadline) { await sleep(Math.min(cooldown, 1500)); continue; }
      throw new SmartleadRateLimitedError(cooldown);
    }
    throw new Error(`Smartlead ${res.status}: ${text.slice(0, 240) || res.statusText}`);
  }
}

export interface ReplyToThreadParams {
  emailStatsId: string;
  emailBody: string;
  replyMessageId: string;
  replyEmailTime: string;
  replyEmailBody: string;
  to?: string;
  cc?: string;
  bcc?: string;
  attachments?: Array<{ name: string; type: string; content: string }>;
}

export async function replyToEmailThread(campaignId: string, params: ReplyToThreadParams): Promise<unknown> {
  const payload: Record<string, unknown> = {
    email_stats_id: params.emailStatsId,
    email_body: params.emailBody,
    reply_message_id: params.replyMessageId,
    reply_email_time: params.replyEmailTime,
    reply_email_body: params.replyEmailBody,
    cc: params.cc || "",
    bcc: params.bcc || "",
  };
  const toOverride = (params.to || "").trim();
  if (toOverride) payload.to_email = toOverride;
  if (params.attachments && params.attachments.length) {
    // Smartlead requires a publicly-fetchable file_url, not inline base64. Persist
    // each file and hand Smartlead a URL it can pull from.
    await connectDB();
    const base = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://portal-thyleads.com").replace(/\/+$/, "");
    const materialized: Array<{ file_name: string; file_url: string }> = [];
    for (const a of params.attachments) {
      if (!a.content) continue;
      const id = `att_${randomUUID()}`;
      await InboxAttachment.create({ id, name: a.name || "attachment", type: a.type || "application/octet-stream", dataBase64: a.content });
      materialized.push({ file_name: a.name || "attachment", file_url: `${base}/api/inbox/attachment/${id}` });
    }
    if (materialized.length) payload.attachments = materialized;
  }
  return smartleadPost(`/campaigns/${encodeURIComponent(campaignId)}/reply-email-thread`, payload);
}

export interface CreatedSmartleadCampaign {
  id: number;
  name?: string;
  created_at?: string;
}

export async function createSmartleadCampaign(name: string, options?: { clientId?: number }): Promise<CreatedSmartleadCampaign> {
  const body: Record<string, unknown> = { name };
  if (typeof options?.clientId === "number") body.client_id = options.clientId;
  const resp = await smartleadPost<CreatedSmartleadCampaign | { campaign?: CreatedSmartleadCampaign; data?: CreatedSmartleadCampaign }>(
    "/campaigns/create",
    body,
  );
  if (resp && typeof resp === "object") {
    if ("id" in resp && typeof (resp as CreatedSmartleadCampaign).id === "number") {
      return resp as CreatedSmartleadCampaign;
    }
    const wrapped = (resp as { campaign?: CreatedSmartleadCampaign; data?: CreatedSmartleadCampaign });
    if (wrapped.campaign?.id) return wrapped.campaign;
    if (wrapped.data?.id) return wrapped.data;
  }
  throw new Error("The sending platform returned an unexpected response");
}

export interface PushSequenceStep {
  step: number;
  delayDays: number;
  subject: string;
  body: string;
  // Optional spintax-expanded variants; the platform rotates them across leads.
  variants?: Array<{ subject: string; body: string }>;
}

export interface SmartleadLeadInput {
  email: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  phone_number?: string;
  website?: string;
  location?: string;
  custom_fields?: Record<string, string>;
  linkedin_profile?: string;
  company_url?: string;
}

export interface AddLeadsResult {
  upload_count?: number;
  total_leads?: number;
  already_added_to_campaign?: number;
  invalid_email_count?: number;
  is_lead_imported_to_campaign?: boolean;
  duplicate_count?: number;
  unsubscribed_leads?: number;
  block_list_leads?: number;
  bounce_count?: number;
  error?: string;
  ok?: boolean;
  raw?: unknown;
}

export async function addLeadsToCampaign(
  campaignId: number | string,
  leads: SmartleadLeadInput[],
  settings?: {
    ignore_global_block_list?: boolean;
    ignore_unsubscribe_list?: boolean;
    ignore_duplicate_leads_in_other_campaign?: boolean;
  },
): Promise<AddLeadsResult> {
  if (!leads.length) return { ok: true, upload_count: 0, total_leads: 0 };
  const settingsPayload = {
    ignore_global_block_list: settings?.ignore_global_block_list ?? false,
    ignore_unsubscribe_list: settings?.ignore_unsubscribe_list ?? false,
    ignore_duplicate_leads_in_other_campaign: settings?.ignore_duplicate_leads_in_other_campaign ?? false,
  };

  const BATCH = 1000;
  const SUM_KEYS = ["upload_count", "total_leads", "already_added_to_campaign", "invalid_email_count", "duplicate_count", "unsubscribed_leads", "block_list_leads", "bounce_count"] as const;
  const agg: AddLeadsResult = { ok: true };
  for (const k of SUM_KEYS) agg[k] = 0;
  const raws: unknown[] = [];

  for (let i = 0; i < leads.length; i += BATCH) {
    const chunk = leads.slice(i, i + BATCH);
    const res = await smartleadPost<AddLeadsResult>(`/campaigns/${encodeURIComponent(campaignId)}/leads`, { lead_list: chunk, settings: settingsPayload });
    raws.push(res);
    if (res) {
      for (const k of SUM_KEYS) agg[k] = (agg[k] || 0) + (res[k] || 0);
      if (res.is_lead_imported_to_campaign) agg.is_lead_imported_to_campaign = true;
    }
  }

  void invalidateSmartleadCache(`/campaigns/${campaignId}/leads`).catch(() => undefined);
  return { ...agg, raw: raws.length === 1 ? raws[0] : raws };
}

export async function assignEmailAccountsToCampaign(
  campaignId: number | string,
  emailAccountIds: number[],
): Promise<{ ok: true }> {
  await smartleadPost(`/campaigns/${encodeURIComponent(campaignId)}/email-accounts`, {
    email_account_ids: emailAccountIds,
  });
  void invalidateSmartleadCache(`/campaigns/${campaignId}/email-accounts`).catch(() => undefined);
  return { ok: true };
}

export async function removeEmailAccountsFromCampaign(
  campaignId: number | string,
  emailAccountIds: number[],
): Promise<{ ok: true }> {
  if (emailAccountIds.length === 0) return { ok: true };
  await smartleadPost(`/campaigns/${encodeURIComponent(campaignId)}/email-accounts`, {
    email_account_ids: emailAccountIds,
  }, { method: "DELETE" });
  void invalidateSmartleadCache(`/campaigns/${campaignId}/email-accounts`).catch(() => undefined);
  return { ok: true };
}

// Set a campaign's sender accounts to EXACTLY `emailAccountIds` — adds the ones
// that are newly selected and removes the ones that were deselected, so changing
// the sender actually replaces the previous one instead of stacking on top.
export async function setCampaignEmailAccounts(
  campaignId: number | string,
  emailAccountIds: number[],
): Promise<{ ok: true; added: number[]; removed: number[] }> {
  const current = await fetchCampaignEmailAccounts(String(campaignId)).catch(() => [] as SmartleadEmailAccount[]);
  const currentIds = new Set(current.map((a) => Number((a as { id?: number }).id)).filter((n) => Number.isFinite(n)));
  const desired = new Set(emailAccountIds.map(Number).filter((n) => Number.isFinite(n)));
  const toAdd = [...desired].filter((id) => !currentIds.has(id));
  const toRemove = [...currentIds].filter((id) => !desired.has(id));
  if (toAdd.length) await assignEmailAccountsToCampaign(campaignId, toAdd);
  if (toRemove.length) await removeEmailAccountsFromCampaign(campaignId, toRemove);
  void invalidateSmartleadCache(`/campaigns/${campaignId}/email-accounts`).catch(() => undefined);
  return { ok: true, added: toAdd, removed: toRemove };
}

// Update a mailbox's daily sending limit in Smartlead (the per-account "message per
// day" cap). Writes `max_email_per_day` (Smartlead's update field; reads come back
// as `message_per_day`) and invalidates the account caches so the next fetch reflects
// the new value — giving a true 2-way sync with the Mailboxes tab.
export async function updateEmailAccountDailyLimit(
  accountId: number | string,
  dailyLimit: number,
): Promise<{ ok: true; dailyLimit: number }> {
  const n = Math.max(0, Math.floor(Number(dailyLimit) || 0));
  await smartleadPost(`/email-accounts/${encodeURIComponent(String(accountId))}`, { max_email_per_day: n });
  void invalidateSmartleadCache(ALL_ACCOUNTS_PATH).catch(() => undefined);
  return { ok: true, dailyLimit: n };
}

export interface ScheduleUpdate {
  timezone?: string;
  days_of_the_week?: number[];
  start_hour?: string;
  end_hour?: string;
  min_time_btw_emails?: number;
  max_new_leads_per_day?: number;
  schedule_start_time?: string | null;
}

export async function updateCampaignSchedule(
  campaignId: number | string,
  schedule: ScheduleUpdate,
): Promise<{ ok: true }> {
  await smartleadPost(`/campaigns/${encodeURIComponent(campaignId)}/schedule`, schedule);
  await invalidateSmartleadCache(`/campaigns/${campaignId}/schedule`).catch(() => undefined);
  return { ok: true };
}

export type StopLeadSetting = "REPLY_TO_AN_EMAIL" | "CLICK_ON_A_LINK" | "OPEN_AN_EMAIL";
export type TrackSetting = "DONT_TRACK_EMAIL_OPEN" | "DONT_TRACK_LINK_CLICK" | "DONT_TRACK_REPLY_TO_AN_EMAIL";

export interface CampaignGeneralSettings {
  stop_lead_settings?: StopLeadSetting;
  track_settings?: TrackSetting[];
  send_as_plain_text?: boolean;
  follow_up_percentage?: number;
  enable_ai_esp_matching?: boolean;
  unsubscribe_text?: string;
  add_unsubscribe_tag?: boolean;
}

export async function fetchCampaignGeneralSettings(campaignId: number | string, opts?: { force?: boolean }): Promise<CampaignGeneralSettings> {
  const c = await fetchCampaign(String(campaignId), { force: opts?.force }) as unknown as Record<string, unknown> | null;
  if (!c) return {};
  // Smartlead READS back track settings in a different (shorter) enum than it WRITES:
  // it returns DONT_EMAIL_OPEN / DONT_LINK_CLICK / DONT_REPLY_TO_AN_EMAIL, but accepts
  // DONT_TRACK_*. Normalize to our canonical DONT_TRACK_* so the toggles reflect state.
  const rawTrack = Array.isArray(c.track_settings) ? (c.track_settings as unknown[]).map((t) => String(t)) : [];
  const trackMap: Record<string, TrackSetting> = {
    DONT_EMAIL_OPEN: "DONT_TRACK_EMAIL_OPEN",
    DONT_LINK_CLICK: "DONT_TRACK_LINK_CLICK",
    DONT_REPLY_TO_AN_EMAIL: "DONT_TRACK_REPLY_TO_AN_EMAIL",
    DONT_TRACK_EMAIL_OPEN: "DONT_TRACK_EMAIL_OPEN",
    DONT_TRACK_LINK_CLICK: "DONT_TRACK_LINK_CLICK",
    DONT_TRACK_REPLY_TO_AN_EMAIL: "DONT_TRACK_REPLY_TO_AN_EMAIL",
  };
  const track = Array.from(new Set(rawTrack.map((t) => trackMap[t]).filter(Boolean))) as TrackSetting[];
  return {
    stop_lead_settings: (typeof c.stop_lead_settings === "string" ? c.stop_lead_settings : "REPLY_TO_AN_EMAIL") as StopLeadSetting,
    track_settings: track,
    send_as_plain_text: !!c.send_as_plain_text,
    follow_up_percentage: typeof c.follow_up_percentage === "number" ? c.follow_up_percentage : 100,
    enable_ai_esp_matching: !!c.enable_ai_esp_matching,
    unsubscribe_text: typeof c.unsubscribe_text === "string" ? c.unsubscribe_text : "",
    add_unsubscribe_tag: !!c.add_unsubscribe_tag,
  };
}

// Rename the campaign on the sending platform so its dashboard name matches the
// name the user chose (otherwise it stays "Untitled Campaign" on Smartlead).
export async function renameSmartleadCampaign(campaignId: number | string, name: string): Promise<{ ok: boolean; error?: string }> {
  const nm = (name || "").trim();
  if (!nm) return { ok: false, error: "empty name" };
  try {
    await smartleadPost(`/campaigns/${encodeURIComponent(campaignId)}/settings`, { name: nm });
    void invalidateSmartleadCache(`/campaigns/${campaignId}`).catch(() => undefined);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "rename failed" };
  }
}

export async function updateCampaignGeneralSettings(
  campaignId: number | string,
  settings: CampaignGeneralSettings,
): Promise<{ ok: true }> {
  const payload: Record<string, unknown> = {};
  if (settings.stop_lead_settings) payload.stop_lead_settings = settings.stop_lead_settings;
  if (settings.track_settings) payload.track_settings = settings.track_settings;
  if (typeof settings.send_as_plain_text === "boolean") payload.send_as_plain_text = settings.send_as_plain_text;
  if (typeof settings.follow_up_percentage === "number") payload.follow_up_percentage = settings.follow_up_percentage;
  if (typeof settings.enable_ai_esp_matching === "boolean") payload.enable_ai_esp_matching = settings.enable_ai_esp_matching;
  if (typeof settings.unsubscribe_text === "string") payload.unsubscribe_text = settings.unsubscribe_text;
  if (typeof settings.add_unsubscribe_tag === "boolean") payload.add_unsubscribe_tag = settings.add_unsubscribe_tag;
  await smartleadPost(`/campaigns/${encodeURIComponent(campaignId)}/settings`, payload);
  await invalidateSmartleadCache(`/campaigns/${campaignId}`).catch(() => undefined);
  return { ok: true };
}

export async function deleteSmartleadCampaign(campaignId: number | string): Promise<{ ok: boolean; error?: string }> {
  const key = apiKey();
  const url = `${BASE_URL}/campaigns/${encodeURIComponent(campaignId)}?api_key=${encodeURIComponent(key)}`;
  const deadline = Date.now() + INTERACTIVE_MAX_WAIT_MS;
  while (true) {
    try { await waitForRateBudget(true); }
    catch { return { ok: false, error: "Sending platform rate limited — try again shortly" }; }
    await acquireSlot();
    let res: Response;
    try {
      res = await fetch(url, { method: "DELETE", cache: "no-store" });
    } finally {
      releaseSlot();
    }
    if (res.ok || res.status === 404) {
      void invalidateSmartleadCache(`/campaigns/${campaignId}`).catch(() => undefined);
      void invalidateSmartleadCache(`/campaigns`).catch(() => undefined);
      return { ok: true };
    }
    const text = await res.text().catch(() => "");
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("Retry-After")) || 0;
      const cooldown = Math.min(Math.max(retryAfter * 1000 || 10_000, 5_000), 60_000);
      tripGlobalCooldown(cooldown, `DELETE /campaigns/${campaignId} 429`);
      if (Date.now() < deadline) { await sleep(Math.min(cooldown, 1500)); continue; }
      return { ok: false, error: "Sending platform rate limited — try again shortly" };
    }
    return { ok: false, error: `Smartlead ${res.status}: ${text.slice(0, 200)}` };
  }
}

export type SmartleadCampaignAction = "START" | "PAUSED" | "STOPPED";

async function rawSmartleadPost(path: string, body: unknown): Promise<{ status: number; bodyText: string; bodyJson: unknown }> {
  const key = apiKey();
  const sep = path.includes("?") ? "&" : "?";
  const url = `${BASE_URL}${path}${sep}api_key=${encodeURIComponent(key)}`;
  await waitForRateBudget(true);
  await acquireSlot();
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } finally {
    releaseSlot();
  }
  const bodyText = await res.text().catch(() => "");
  let bodyJson: unknown = null;
  try { bodyJson = bodyText ? JSON.parse(bodyText) : null; } catch { bodyJson = null; }
  return { status: res.status, bodyText, bodyJson };
}

function smartleadResponseIsOk(status: number, json: unknown): boolean {
  if (status >= 200 && status < 300) return true;
  if (!json || typeof json !== "object") return false;
  const j = json as { ok?: unknown; success?: unknown; status?: unknown };
  if (j.ok === true || j.ok === "true") return true;
  if (j.success === true || j.success === "true") return true;
  if (typeof j.status === "string" && j.status.toLowerCase() === "success") return true;
  return false;
}

/**
 * Smartlead says "no" inside a 200.
 *
 * The reconnect endpoint answers HTTP 200 with a body explaining that it did nothing — a
 * daily quota spent, most often — and a status-code check reads that as success. That is
 * how unblocking 42 mailboxes reported 42 successes while Smartlead had declined every
 * one: the UI said "Reconnect queued" for all of them and not a single connection was
 * retried. A reply that says a limit was hit is a failure however it is dressed.
 *
 * Deliberately narrow. It matches refusals actually seen from this endpoint rather than
 * second-guessing every 200 Smartlead sends, because treating an unrecognised success as
 * a failure would be its own kind of lie.
 */
const RECONNECT_REFUSALS = [
  /cannot be consumed/i,
  /more than \d+ times/i,
  /limit (has been )?(reached|exceeded)/i,
  /quota (exceeded|reached)/i,
  /too many requests/i,
];

function reconnectRefusal(json: unknown): string {
  if (!json || typeof json !== "object") return "";
  const msg = String((json as { message?: unknown }).message ?? "").trim();
  if (!msg) return "";
  return RECONNECT_REFUSALS.some((re) => re.test(msg)) ? msg : "";
}

/**
 * Register a sending address with the platform so campaigns can actually send from it.
 *
 * POST /email-accounts/save requires real mailbox credentials — username, password,
 * smtp_host/port and imap_host/port — because the platform has to log in and send. Proving
 * somebody owns an address (which is what our own code-to-the-address check does) is a
 * different question and does not answer this one, so the credentials have to be supplied.
 *
 * The password is passed straight through and never stored on our side: the platform is
 * where mailbox credentials already live for every other account, and holding a second
 * copy would add a place to leak from without adding a capability.
 */
export type SaveEmailAccountInput = {
  fromName: string;
  fromEmail: string;
  username: string;
  password: string;
  smtpHost: string;
  smtpPort: number;
  smtpPortType?: "TLS" | "SSL";
  imapHost: string;
  imapPort: number;
  maxEmailPerDay?: number;
  warmupEnabled?: boolean;
  warmupPerDay?: number;
  dailyRampup?: number;
};

export async function saveEmailAccountToSmartlead(input: SaveEmailAccountInput): Promise<{ id: number | null; raw: unknown }> {
  const body: Record<string, unknown> = {
    from_name: input.fromName || input.fromEmail,
    from_email: input.fromEmail,
    // user_name, not username. The published docs say "username"; the API rejects that and
    // asks for user_name, which only a real call reveals.
    user_name: input.username || input.fromEmail,
    password: input.password,
    smtp_host: input.smtpHost,
    smtp_port: Number(input.smtpPort),
    // smtp_port_type is documented as required and is in fact REJECTED — "not allowed".
    // The port itself carries the intent (587 submission, 465 implicit TLS).
    imap_host: input.imapHost,
    imap_port: Number(input.imapPort),
  };
  if (input.maxEmailPerDay) body.max_email_per_day = Number(input.maxEmailPerDay);

  // warmup_enabled is required, which the published docs do not mention — the API asks for
  // it. Warmup is on by default because a brand-new sending address that starts at full
  // volume is the fastest way to get a domain filtered; the ramp mirrors the defaults the
  // mailbox screens already assume.
  body.warmup_enabled = input.warmupEnabled !== false;
  body.total_warmup_per_day = Number(input.warmupPerDay) || 40;
  body.daily_rampup = Number(input.dailyRampup) || 3;

  const res = await smartleadPost<Record<string, unknown>>("/email-accounts/save", body);
  // The id comes back under a few different names depending on create vs update.
  const raw = res as Record<string, unknown>;
  const nested = (raw?.data || raw?.emailAccount || {}) as Record<string, unknown>;
  const idish = raw?.id ?? raw?.emailAccountId ?? raw?.email_account_id ?? nested?.id;
  const id = Number(idish);
  await invalidateSmartleadCache(ALL_ACCOUNTS_PATH).catch(() => undefined);
  responseCache.delete(ALL_ACCOUNTS_PATH);
  inFlight.delete(ALL_ACCOUNTS_PATH);
  return { id: Number.isFinite(id) && id > 0 ? id : null, raw: res };
}

export async function unblockEmailAccount(emailAccountId: number | string): Promise<{ ok: true; via: string; message?: string; raw?: unknown }> {
  const numericId = Number(emailAccountId);
  const attempts: Array<{ path: string; body: unknown; label: string }> = [
    {
      path: `/email-accounts/reconnect-failed-email-accounts`,
      body: Number.isFinite(numericId) ? { email_account_ids: [numericId] } : {},
      label: "reconnect-failed-email-accounts",
    },
  ];
  const errors: string[] = [];
  let success: { via: string; raw: unknown; message?: string } | null = null;
  for (const a of attempts) {
    const { status, bodyText, bodyJson } = await rawSmartleadPost(a.path, a.body);
    if (smartleadResponseIsOk(status, bodyJson)) {
      const refused = reconnectRefusal(bodyJson);
      if (refused) { errors.push(`${a.label}: ${refused}`); continue; }
      const message = bodyJson && typeof bodyJson === "object"
        ? (bodyJson as { message?: string }).message
        : undefined;
      success = { via: a.label, raw: bodyJson || bodyText, message };
      break;
    }
    const snippet = (typeof bodyText === "string" ? bodyText.slice(0, 200) : "");
    errors.push(`${a.label}: HTTP ${status} ${snippet}`);
  }
  if (!success) {
    throw new Error(`Smartlead reconnect failed. ${errors.join(" | ")}`);
  }
  responseCache.delete(ALL_ACCOUNTS_PATH);
  inFlight.delete(ALL_ACCOUNTS_PATH);
  await invalidateSmartleadCache(ALL_ACCOUNTS_PATH).catch(() => undefined);
  return { ok: true, via: success.via, message: success.message, raw: success.raw };
}

export async function updateCampaignStatus(
  campaignId: number | string,
  status: SmartleadCampaignAction,
): Promise<{ ok: true }> {
  await smartleadPost(`/campaigns/${encodeURIComponent(campaignId)}/status`, { status });
  void invalidateSmartleadCache(`/campaigns/${campaignId}`).catch(() => undefined);
  return { ok: true };
}

export async function addSmartleadSequences(campaignId: number, steps: PushSequenceStep[]): Promise<void> {
  if (!steps.length) return;
  const LABELS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
  const payload = {
    sequences: steps.map((s) => {
      const vs = (s.variants && s.variants.length ? s.variants : [{ subject: s.subject || "", body: s.body || "" }]).slice(0, LABELS.length);
      return {
        seq_number: s.step,
        // Smartlead is asymmetric: it WRITES only snake_case `delay_in_days` (and
        // rejects `delayInDays` with a 400) but READS back camelCase `delayInDays`.
        seq_delay_details: { delay_in_days: Math.max(0, s.delayDays || 0) },
        variant_distribution_type: "MANUAL_EQUAL",
        seq_variants: vs.map((v, i) => ({
          variant_label: LABELS[i] || `V${i + 1}`,
          subject: v.subject || "",
          email_body: v.body || "",
        })),
      };
    }),
  };
  await smartleadPost(`/campaigns/${encodeURIComponent(campaignId)}/sequences`, payload);
}



// Remove one lead from a campaign. User-initiated write, so a bounded await here is
// fine — unlike the read paths, which must never block on the sending platform.
export async function deleteCampaignLead(campaignId: string, leadId: string): Promise<void> {
  const key = apiKey();
  const url = `${BASE_URL}/campaigns/${encodeURIComponent(campaignId)}/leads/${encodeURIComponent(leadId)}?api_key=${encodeURIComponent(key)}`;
  await waitForRateBudget(true);
  await acquireSlot();
  let res: Response;
  try {
    res = await fetch(url, { method: "DELETE", cache: "no-store" });
  } finally {
    releaseSlot();
  }
  const text = await res.text().catch(() => "");
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!smartleadResponseIsOk(res.status, json)) {
    throw new Error(`Delete failed (${res.status})${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
}
