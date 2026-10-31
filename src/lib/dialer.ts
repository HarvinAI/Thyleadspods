
import { splitE164 } from "@/lib/dialer-number";

const BASE = "https://api.frejun.com/api/v2";
const BASE_V1 = "https://api.frejun.com/api/v1";

const TIMEOUT_MS = 12_000;
export function parseDialerTs(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const raw = /[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${String(iso).replace(" ", "T")}Z`;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d : null;
}

export const MAX_PAGE_SIZE = 100;

export type DialerResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

export function dialerConfigured(): boolean {
  return !!(process.env.DIALER_API_KEY || "").trim();
}

function authHeader(): string {
  const key = (process.env.DIALER_API_KEY || "").trim();
  if (!key) return "";
  if (/^Bearer\s|^Api-Key\s/i.test(key)) return key;
  return key.split(".").length === 3 ? `Bearer ${key}` : `Api-Key ${key}`;
}

async function call<T>(path: string, init: RequestInit = {}, base = BASE, authOverride = ""): Promise<DialerResult<T>> {
  const auth = authOverride || authHeader();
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

export type DialerTag = { id: number; name: string };
export type DialerCall = {
  id: number;
  call_id: string | null;
  candidate_name: string;
  candidate_number: string | null;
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

export function toDialerDate(iso: string, endOfDay = false): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  const time = endOfDay ? "23:59:59" : "00:00:00";
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)} ${time}`;
}

export async function listCalls(opts: {
  page?: number; pageSize?: number; userEmail?: string; number?: string; from?: string; to?: string; token?: string;
} = {}): Promise<DialerResult<DialerCallPage>> {
  const res = await call<{ success: boolean; data: DialerCallPage }>(
    `/integrations/calls/${qs({
      page: opts.page || 1,
      page_size: Math.min(Math.max(1, opts.pageSize || 50), MAX_PAGE_SIZE),
      user_email: opts.userEmail,
      candidate_number: opts.number,
      date: opts.from ? toDialerDate(opts.from) : undefined,
      date_end: opts.to ? toDialerDate(opts.to, true) : undefined,
    })}`,
    {},
    BASE,
    opts.token ? `Bearer ${opts.token}` : "",
  );
  if (!res.ok && /no\s*call\s*log/i.test(res.error)) return { ok: true, data: { count: 0, next: null, previous: null, results: [] } };
  if (!res.ok) return res;
  const d = res.data?.data;
  const results = (d?.results || []).map((r) => {
    const raw = r as DialerCall & { recruiter?: string; recruiter_notes?: string };
    return { ...raw, creator: raw.creator || raw.recruiter || "", notes: raw.notes ?? raw.recruiter_notes ?? null };
  });
  return { ok: true, data: { count: d?.count || 0, next: d?.next ?? null, previous: d?.previous ?? null, results } };
}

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

export type DialerUser = {
  first_name: string; last_name: string; email: string; is_active: boolean;
  user_id: string; phone: string; status: string | null; date_joined: string | null;
  roles: unknown[]; virtual_numbers: Array<{ number: number | string; country_code: string; name: string }>;
};

export async function listUsers(token = ""): Promise<DialerResult<DialerUser[]>> {
  const res = await call<{ data: DialerUser[] }>("/integrations/users/", {}, BASE, token ? `Bearer ${token}` : "");
  return res.ok ? { ok: true, data: res.data?.data || [] } : res;
}

export function dialerTeamName(): string {
  return (process.env.DIALER_TEAM_NAME || "Thyleads Private Limited").trim();
}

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

export async function listNumbers(token = ""): Promise<DialerResult<DialerNumber[]>> {
  const res = await call<{ data: DialerNumber[] }>("/integrations/retrieve-virtual-numbers/", {}, BASE, token ? `Bearer ${token}` : "");
  return res.ok ? { ok: true, data: res.data?.data || [] } : res;
}

export type DialerContactList = {
  id: number; list_id: string; title: string; total_contacts: number; assigned_contacts: number;
  created_at: string; updated_at: string;
};

export async function listContactLists(email: string, page = 1, pageSize = 50, token = ""): Promise<DialerResult<{ count: number; results: DialerContactList[] }>> {
  const res = await call<{ data: { count: number; results: DialerContactList[] } }>(`/integrations/contact-list/${qs({ email, page, page_size: pageSize })}`, {}, BASE, token ? `Bearer ${token}` : "");
  if (!res.ok) return res;
  return { ok: true, data: { count: res.data?.data?.count || 0, results: res.data?.data?.results || [] } };
}

export type NewContact = { name: string; number: string; role?: string; company?: string };

export async function createContactList(input: { user: string; title: string; contacts: NewContact[]; token?: string }): Promise<DialerResult<unknown>> {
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
  }, BASE, input.token ? `Bearer ${input.token}` : "");
}

export async function contactListDetail(email: string, listId: string, token = ""): Promise<DialerResult<unknown>> {
  return call(`/integrations/contact-list/${qs({ email, list_id: listId })}`, {}, BASE, token ? `Bearer ${token}` : "");
}

export async function deleteContactList(email: string, listId: string, token = ""): Promise<DialerResult<unknown>> {
  return call(`/integrations/contact-list/${qs({ email, list_id: listId })}`, { method: "DELETE" }, BASE, token ? `Bearer ${token}` : "");
}

export async function defaultDialerUser(): Promise<string> {
  const users = await listUsers();
  if (!users.ok) return "";
  return (users.data.find((u) => u.is_active) || users.data[0])?.email || "";
}

export type DialerAnalyticsRow = { user: string; total_calls: number; answered_calls: number; total_minutes: string | null };

function ymd(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : "";
}

export async function callAnalytics(opts: { from?: string; to?: string; token?: string } = {}): Promise<DialerResult<DialerAnalyticsRow[]>> {
  const to = opts.to ? ymd(opts.to) : ymd(new Date().toISOString());
  const from = opts.from ? ymd(opts.from) : ymd(new Date(Date.now() - 30 * 86_400_000).toISOString());
  const res = await call<{ data: DialerAnalyticsRow[] }>(
    `/integrations/call-analytics/${qs({ date_start: from, date_end: to })}`,
    {},
    BASE,
    opts.token ? `Bearer ${opts.token}` : "",
  );
  return res.ok ? { ok: true, data: res.data?.data || [] } : res;
}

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

export type NewDialerUser = {
  creator: string; email: string; roles: number[]; license: "Plan" | "Viewer"; number: string;
  firstName: string; lastName?: string; addons?: string[];
};

export async function createDialerUser(input: NewDialerUser): Promise<DialerResult<{ user_id?: string; email?: string }>> {
  const res = await call<{ data?: { user_id?: string; email?: string } }>("/integrations/users/", {
    method: "POST",
    body: JSON.stringify({
      creator: input.creator,
      email: input.email,
      roles: input.roles,
      license: input.license,
      number: input.number,
      first_name: input.firstName,
      ...(input.lastName ? { last_name: input.lastName } : {}),
      ...(input.addons?.length ? { addon_licenses: input.addons } : {}),
    }),
  });
  return res.ok ? { ok: true, data: res.data?.data || {} } : res;
}
