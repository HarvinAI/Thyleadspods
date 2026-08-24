/**
 * The calling platform behind the Dialer tab.
 *
 * Upstream is FreJun's v2 integrations API (https://api.frejun.com). That name belongs in
 * this file and nowhere else — the product presents calling as its own, exactly as it
 * does for the email engine, so no route path, response field or piece of UI copy repeats
 * it. Call it "the dialer" everywhere above this module.
 *
 * Everything here is read-mostly and fails fast. A calling API is a third party on the
 * far side of the internet, and a route handler that waits on one can hold a request open
 * long enough to starve the server of workers — the same failure the Smartlead split
 * exists to prevent. So every call carries a hard timeout and returns a typed failure
 * rather than throwing into a request.
 */

import { splitE164 } from "@/lib/dialer-number";

const BASE = "https://api.frejun.com/api/v2";
/** Placing a call is the one v1 endpoint that has no v2 equivalent. */
const BASE_V1 = "https://api.frejun.com/api/v1";

/** How long any single upstream call may take before we give up on it. */
const TIMEOUT_MS = 12_000;
/**
 * Read a timestamp from the calling platform.
 *
 * Its timestamps carry no zone, and its own documentation says to treat those as
 * Asia/Kolkata. That is wrong, at least for call timestamps: a call placed at 23:50 IST
 * is stored as 18:20, and the vendor's own dashboard renders it back as 11:50 PM by
 * ADDING 5:30. So the naive value is UTC, and reading it as IST puts every call five and
 * a half hours in the past.
 *
 * Verified against a call visible in both interfaces at once — 2026-08-21T11:20:36 in the
 * API, "4:50 PM" in theirs.
 */
export function parseDialerTs(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const raw = /[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${String(iso).replace(" ", "T")}Z`;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d : null;
}

/** The largest page the call log will serve; asking for more is a 400, not a truncation. */
export const MAX_PAGE_SIZE = 100;

export type DialerResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

export function dialerConfigured(): boolean {
  return !!(process.env.DIALER_API_KEY || "").trim();
}

/**
 * The upstream accepts either a static API key or an OAuth bearer token, and the two use
 * different schemes. Rather than make the operator care, we look at the credential: a
 * JWT-shaped value is a bearer token, anything else is an API key.
 */
function authHeader(): string {
  const key = (process.env.DIALER_API_KEY || "").trim();
  if (!key) return "";
  if (/^Bearer\s|^Api-Key\s/i.test(key)) return key;
  return key.split(".").length === 3 ? `Bearer ${key}` : `Api-Key ${key}`;
}

async function call<T>(path: string, init: RequestInit = {}, base = BASE): Promise<DialerResult<T>> {
  const auth = authHeader();
  if (!auth) return { ok: false, error: "The dialer is not connected yet.", status: 503 };
  try {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        Authorization: auth,
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const text = await res.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    if (!res.ok) {
      const b = (body && typeof body === "object" ? body : {}) as { message?: unknown; detail?: unknown };
      const msg = String(b.message || b.detail || "").trim() || `The dialer returned ${res.status}.`;
      return { ok: false, error: msg, status: res.status };
    }
    return { ok: true, data: body as T };
  } catch (e) {
    // A timeout and a DNS failure are the same thing to a caller: no answer.
    const aborted = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { ok: false, error: aborted ? "The dialer did not respond in time." : "Could not reach the dialer.", status: 504 };
  }
}

function qs(params: Record<string, string | number | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

// ── Call logs ────────────────────────────────────────────────────────────────

export type DialerTag = { id: number; name: string };
export type DialerCall = {
  id: number;
  call_id: string | null;
  candidate_name: string;
  candidate_number: string | null;
  /**
   * Who made the call. The published spec calls this `creator`; the live API returns
   * `recruiter` (and `recruiter_notes`), which its own docs mark deprecated elsewhere.
   * Normalised on the way through so nothing above this module has to know that.
   */
  creator: string;
  virtual_number: string | null;
  call_reason: string | null;
  call_outcome: string | null;
  cost: string | null;
  notes: string | null;
  call_type: string | null;
  call_start_time: string | null;
  call_end_time: string | null;
  status: string;
  call_duration: number;
  recording_url: string;
  campaign_name: string | null;
  tags: DialerTag[];
};
export type DialerCallPage = { count: number; next: string | null; previous: string | null; results: DialerCall[] };

/**
 * Dates go up in the upstream's own format (DD/MM/YY HH:MM:SS), which is not a format any
 * caller should have to know about — they pass ISO and this converts.
 */
export function toDialerDate(iso: string, endOfDay = false): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  const time = endOfDay ? "23:59:59" : "00:00:00";
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)} ${time}`;
}

export async function listCalls(opts: {
  page?: number; pageSize?: number; userEmail?: string; number?: string; from?: string; to?: string;
} = {}): Promise<DialerResult<DialerCallPage>> {
  const res = await call<{ success: boolean; data: DialerCallPage }>(
    `/integrations/calls/${qs({
      page: opts.page || 1,
      // The upstream rejects anything over 100 with "Invalid data - ['page_size']", so
      // it is clamped here rather than trusted at each call site.
      page_size: Math.min(Math.max(1, opts.pageSize || 50), MAX_PAGE_SIZE),
      user_email: opts.userEmail,
      candidate_number: opts.number,
      date: opts.from ? toDialerDate(opts.from) : undefined,
      date_end: opts.to ? toDialerDate(opts.to, true) : undefined,
    })}`,
  );
  if (!res.ok) return res;
  const d = res.data?.data;
  const results = (d?.results || []).map((r) => {
    const raw = r as DialerCall & { recruiter?: string; recruiter_notes?: string };
    return { ...raw, creator: raw.creator || raw.recruiter || "", notes: raw.notes ?? raw.recruiter_notes ?? null };
  });
  return { ok: true, data: { count: d?.count || 0, next: d?.next ?? null, previous: d?.previous ?? null, results } };
}

/** Reason, outcome and tags are ours to set — this is what makes those columns editable. */
export async function updateCall(input: {
  callId: number | string; number?: string; callReason?: string; callOutcome?: string; notes?: string; tagIds?: number[];
}): Promise<DialerResult<unknown>> {
  const body: Record<string, unknown> = { call_id: input.callId };
  if (input.callReason !== undefined) body.call_reason = input.callReason;
  if (input.callOutcome !== undefined) body.call_outcome = input.callOutcome;
  if (input.notes !== undefined) body.notes = input.notes;
  if (input.tagIds !== undefined) body.tag_ids = input.tagIds;
  return call(`/integrations/update-call-log/${qs({ candidate_number: input.number })}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

// ── Dispositions: the allowed values behind the Reason / Outcome / Tag pickers ──

export type Dispositions = { call_reason: string[]; call_outcome: string[]; call_tag: DialerTag[] };

export async function listDispositions(): Promise<DialerResult<Dispositions>> {
  const res = await call<{ call_reason?: unknown[]; call_outcome?: unknown[]; call_tag?: unknown[] }>("/integrations/organization-detail-api/");
  if (!res.ok) return res;
  const norm = (v: unknown[] | undefined): string[] =>
    (v || []).map((x) => (typeof x === "string" ? x : String((x as { name?: string })?.name || ""))).filter(Boolean);
  const tags = (res.data?.call_tag || []).map((x) =>
    typeof x === "string" ? { id: 0, name: x } : { id: Number((x as DialerTag)?.id) || 0, name: String((x as DialerTag)?.name || "") },
  ).filter((t) => t.name);
  return { ok: true, data: { call_reason: norm(res.data?.call_reason), call_outcome: norm(res.data?.call_outcome), call_tag: tags } };
}

// ── Users, numbers, contact lists, analytics ─────────────────────────────────

export type DialerUser = {
  first_name: string; last_name: string; email: string; is_active: boolean;
  user_id: string; phone: string; status: string | null; date_joined: string | null;
  roles: unknown[]; virtual_numbers: Array<{ number: number | string; country_code: string; name: string }>;
};

export async function listUsers(): Promise<DialerResult<DialerUser[]>> {
  const res = await call<{ data: DialerUser[] }>("/integrations/users/");
  return res.ok ? { ok: true, data: res.data?.data || [] } : res;
}

/**
 * The team a calling user belongs to.
 *
 * The platform has Teams in its own interface but exposes nothing for them in the API —
 * "team" does not appear anywhere in its schema. So the name is ours to state, and it is
 * the organisation's, not a pod: pods are how the agency splits its own staff across
 * clients, which has nothing to do with which telephony account a call went out on.
 */
export function dialerTeamName(): string {
  return (process.env.DIALER_TEAM_NAME || "Thyleads Private Limited").trim();
}

/** Give a user a virtual number to call from, or take one away. */
export async function assignNumbers(input: {
  userId: string;
  outbound?: string[];
  inbound?: string[];
  operation: "add" | "remove";
}): Promise<DialerResult<unknown>> {
  return call("/integrations/assign-virtual-numbers/", {
    method: "POST",
    body: JSON.stringify({
      user_id: input.userId,
      ...(input.outbound?.length ? { outbound_cvn_ids: input.outbound } : {}),
      ...(input.inbound?.length ? { inbound_cvn_ids: input.inbound } : {}),
      operation: input.operation,
    }),
  });
}

/** Change a calling user — their name, licence, browser calling, or whether they are on. */
export async function updateDialerUser(email: string, patch: Record<string, unknown>): Promise<DialerResult<unknown>> {
  return call(`/integrations/user/${qs({ email })}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export type DialerRole = { id: number | string; name: string };

export async function listRoles(): Promise<DialerResult<DialerRole[]>> {
  const res = await call<{ data?: DialerRole[] }>("/integrations/roles/");
  return res.ok ? { ok: true, data: res.data?.data || [] } : res;
}

export type DialerNumber = {
  name: string; number: string; country_code: string; virtual_number_id: string;
  created_at: string; inbound_user_id: string | null; outbound_user_ids: unknown[];
};

/**
 * Real names for calling users, keyed by email.
 *
 * The call log identifies whoever made a call by email alone, so a name has to come from
 * the user list. Deriving one from the address instead ("akash@…" → "Akash") drops the
 * surname and quietly disagrees with what the platform's own screens show.
 */
export async function namesByEmail(): Promise<Record<string, string>> {
  const res = await listUsers();
  if (!res.ok) return {};
  const out: Record<string, string> = {};
  for (const u of res.data) {
    const email = (u.email || "").toLowerCase();
    const name = `${u.first_name || ""} ${u.last_name || ""}`.trim();
    if (email && name) out[email] = name;
  }
  return out;
}

export async function listNumbers(): Promise<DialerResult<DialerNumber[]>> {
  const res = await call<{ data: DialerNumber[] }>("/integrations/retrieve-virtual-numbers/");
  return res.ok ? { ok: true, data: res.data?.data || [] } : res;
}

export type DialerContactList = {
  id: number; list_id: string; title: string; total_contacts: number; assigned_contacts: number;
  created_at: string; updated_at: string;
};

export async function listContactLists(email: string, page = 1, pageSize = 50): Promise<DialerResult<{ count: number; results: DialerContactList[] }>> {
  const res = await call<{ data: { count: number; results: DialerContactList[] } }>(`/integrations/contact-list/${qs({ email, page, page_size: pageSize })}`);
  if (!res.ok) return res;
  return { ok: true, data: { count: res.data?.data?.count || 0, results: res.data?.data?.results || [] } };
}

export type NewContact = { name: string; number: string; role?: string; company?: string };

/**
 * Create a contact list.
 *
 * The platform wants each contact as `{ name, contact, country_code }` — the number split
 * in two — and rejects a whole E.164 string with `Invalid data - ['contact',
 * 'country_code']`, naming the fields it wanted rather than the one it got.
 *
 * Role and company ride along in `custom_data`, where `company_name` is a key the platform
 * recognises; the role has no home of its own there, so it goes in the note, which is
 * where a caller would look for it.
 */
export async function createContactList(input: { user: string; title: string; contacts: NewContact[] }): Promise<DialerResult<unknown>> {
  const contacts = input.contacts
    .map((c) => {
      const { countryCode, national } = splitE164(c.number);
      if (!national) return null;
      const custom: Record<string, string> = {};
      if (c.company) custom.company_name = c.company;
      if (c.role) custom.role = c.role;
      return {
        name: c.name || national,
        contact: national,
        country_code: countryCode,
        ...(c.role ? { notes: c.role } : {}),
        ...(Object.keys(custom).length ? { custom_data: custom } : {}),
      };
    })
    .filter(Boolean);

  return call("/integrations/contact-list/", {
    method: "POST",
    body: JSON.stringify({ user: input.user, title: input.title, contacts }),
  });
}

export async function deleteContactList(email: string, listId: string): Promise<DialerResult<unknown>> {
  return call(`/integrations/contact-list/${qs({ email, list_id: listId })}`, { method: "DELETE" });
}

/**
 * Whose contact lists to show when nobody has been asked.
 *
 * Lists belong to a user rather than to the account, so reading them needs an owner. The
 * first active user is the sensible default for a single-operator account and is simply
 * the starting selection where there are several.
 */
export async function defaultDialerUser(): Promise<string> {
  const users = await listUsers();
  if (!users.ok) return "";
  return (users.data.find((u) => u.is_active) || users.data[0])?.email || "";
}

export type DialerAnalyticsRow = { user: string; total_calls: number; answered_calls: number; total_minutes: string | null };

/** Analytics dates are plain YYYY-MM-DD and both are required — unlike the call log,
 *  which wants DD/MM/YY HH:MM:SS. Two endpoints, two formats; callers pass ISO. */
function ymd(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : "";
}

export async function callAnalytics(opts: { from?: string; to?: string } = {}): Promise<DialerResult<DialerAnalyticsRow[]>> {
  const to = opts.to ? ymd(opts.to) : ymd(new Date().toISOString());
  const from = opts.from ? ymd(opts.from) : ymd(new Date(Date.now() - 30 * 86_400_000).toISOString());
  const res = await call<{ data: DialerAnalyticsRow[] }>(
    `/integrations/call-analytics/${qs({ date_start: from, date_end: to })}`,
  );
  return res.ok ? { ok: true, data: res.data?.data || [] } : res;
}

/** Place an outbound call. Two-legged: the platform rings the user first, then the contact. */
export async function placeCall(input: {
  userEmail: string; number: string; virtualNumber?: string; name?: string;
}): Promise<DialerResult<unknown>> {
  return call("/integrations/create-call/", {
    method: "POST",
    body: JSON.stringify({
      user_email: input.userEmail,
      candidate_number: input.number,
      ...(input.virtualNumber ? { virtual_number: input.virtualNumber } : {}),
      ...(input.name ? { candidate_name: input.name } : {}),
    }),
  }, BASE_V1);
}
