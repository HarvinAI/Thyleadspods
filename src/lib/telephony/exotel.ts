export type ExotelRegion = "in" | "sg";
export type ExotelCreds = { sid: string; apiKey: string; apiToken: string; region: ExotelRegion };
export type ExotelResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

export type ExotelCall = {
  sid: string;
  status: string;
  direction: string;
  from: string;
  to: string;
  callerId: string;
  startTime: string;
  endTime: string;
  duration: number;
  conversationDuration: number;
  price: number | null;
  recordingUrl: string;
  leg1Status: string;
  leg2Status: string;
  dateCreated: string;
};

export type ExotelNumber = { sid: string; phoneNumber: string; friendlyName: string; country: string; region: string; voice: boolean; sms: boolean };
export type AvailableNumber = { phoneNumber: string; friendlyName: string; country: string; region: string; numberType: string; rentalPrice: string; voice: boolean; sms: boolean };

const TIMEOUT_MS = 12_000;

export const hostOf = (region: ExotelRegion) => (region === "sg" ? "api.exotel.com" : "api.in.exotel.com");
const base = (c: ExotelCreds) => `https://${hostOf(c.region)}`;
const auth = (c: ExotelCreds) => `Basic ${Buffer.from(`${c.apiKey}:${c.apiToken}`).toString("base64")}`;

function messageOf(body: unknown, status: number): string {
  const b = body as { RestException?: unknown } | null;
  const ex = b?.RestException;
  const first = Array.isArray(ex) ? ex[0] : ex;
  const m = (first as { Message?: string; Description?: string } | undefined)?.Message || (first as { Description?: string } | undefined)?.Description;
  if (m) return String(m).replace(/;\s*$/, "");
  if (status === 401) return "The account SID, API key or API token is wrong.";
  if (status === 429) return "Too many requests to the calling provider. Try again in a minute.";
  return `The calling provider returned ${status}.`;
}

async function request<T>(c: ExotelCreds, path: string, init: { method?: string; form?: Record<string, string | string[] | undefined>; query?: Record<string, string | undefined> } = {}): Promise<ExotelResult<T>> {
  const url = new URL(`${base(c)}${path}`);
  for (const [k, v] of Object.entries(init.query || {})) if (v !== undefined && v !== "") url.searchParams.set(k, v);
  let body: URLSearchParams | undefined;
  if (init.form) {
    body = new URLSearchParams();
    for (const [k, v] of Object.entries(init.form)) {
      if (v === undefined || v === "") continue;
      if (Array.isArray(v)) v.forEach((x, i) => body!.append(`${k}[${i}]`, x));
      else body.append(k, v);
    }
  }
  try {
    const res = await fetch(url, {
      method: init.method || (body ? "POST" : "GET"),
      headers: { Authorization: auth(c), Accept: "application/json", ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const text = await res.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    const failed = !res.ok || !!(json && (json as { RestException?: unknown }).RestException);
    if (failed) return { ok: false, status: res.ok ? 400 : res.status, error: messageOf(json, res.status) };
    return { ok: true, data: json as T };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { ok: false, status: 504, error: timeout ? "The calling provider took too long to answer." : "Couldn't reach the calling provider." };
  }
}

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

type RawCall = {
  Sid?: string; Status?: string; Direction?: string; From?: string; To?: string; PhoneNumberSid?: string;
  StartTime?: string; EndTime?: string; Duration?: unknown; Price?: unknown; RecordingUrl?: string; DateCreated?: string;
  Details?: { ConversationDuration?: unknown; Leg1Status?: string; Leg2Status?: string };
};

function mapCall(r: RawCall): ExotelCall {
  const price = r.Price === null || r.Price === undefined || r.Price === "" ? null : num(r.Price);
  return {
    sid: str(r.Sid), status: str(r.Status), direction: str(r.Direction), from: str(r.From), to: str(r.To), callerId: str(r.PhoneNumberSid),
    startTime: str(r.StartTime), endTime: str(r.EndTime), duration: num(r.Duration), conversationDuration: num(r.Details?.ConversationDuration),
    price, recordingUrl: str(r.RecordingUrl), leg1Status: str(r.Details?.Leg1Status), leg2Status: str(r.Details?.Leg2Status), dateCreated: str(r.DateCreated),
  };
}

export async function balance(c: ExotelCreds): Promise<ExotelResult<{ amount: number }>> {
  const r = await request<{ Balance?: { Amount?: unknown } }>(c, `/v1/Accounts/${encodeURIComponent(c.sid)}/Balance.json`);
  return r.ok ? { ok: true, data: { amount: num(r.data?.Balance?.Amount) } } : r;
}

export async function detectRegion(sid: string, apiKey: string, apiToken: string): Promise<ExotelResult<{ region: ExotelRegion; amount: number }>> {
  let last: ExotelResult<{ amount: number }> = { ok: false, status: 401, error: "The account SID, API key or API token is wrong." };
  for (const region of ["in", "sg"] as ExotelRegion[]) {
    const r = await balance({ sid, apiKey, apiToken, region });
    if (r.ok) return { ok: true, data: { region, amount: r.data.amount } };
    if (r.status !== 401 && r.status !== 403) last = r;
  }
  return last as ExotelResult<never>;
}

export async function listNumbers(c: ExotelCreds): Promise<ExotelResult<ExotelNumber[]>> {
  const r = await request<{ incoming_phone_numbers?: Array<Record<string, unknown>> }>(c, `/v2_beta/Accounts/${encodeURIComponent(c.sid)}/IncomingPhoneNumbers`, { query: { page_size: "100" } });
  if (!r.ok) return r.status === 404 ? { ok: true, data: [] } : r;
  return {
    ok: true,
    data: (r.data?.incoming_phone_numbers || []).map((n) => {
      const caps = (n.capabilities || {}) as { voice?: boolean; sms?: boolean };
      return { sid: str(n.sid), phoneNumber: str(n.phone_number), friendlyName: str(n.friendly_name), country: str(n.country), region: str(n.region), voice: caps.voice !== false, sms: !!caps.sms };
    }),
  };
}

export async function availableNumbers(c: ExotelCreds, country: string, type: string, opts: { contains?: string; inRegion?: string } = {}): Promise<ExotelResult<AvailableNumber[]>> {
  const r = await request<Array<Record<string, unknown>>>(c, `/v2_beta/Accounts/${encodeURIComponent(c.sid)}/AvailablePhoneNumbers/${encodeURIComponent(country)}/${encodeURIComponent(type)}`, { query: { Contains: opts.contains, InRegion: opts.inRegion } });
  if (!r.ok) return r;
  return {
    ok: true,
    data: (Array.isArray(r.data) ? r.data : []).map((n) => {
      const caps = (n.capabilities || {}) as { voice?: boolean; sms?: boolean };
      return { phoneNumber: str(n.phone_number), friendlyName: str(n.friendly_name), country: str(n.country), region: str(n.region), numberType: str(n.number_type), rentalPrice: str(n.rental_price), voice: caps.voice !== false, sms: !!caps.sms };
    }),
  };
}

export async function purchaseNumber(c: ExotelCreds, phoneNumber: string, friendlyName?: string): Promise<ExotelResult<ExotelNumber>> {
  const r = await request<Record<string, unknown>>(c, `/v2_beta/Accounts/${encodeURIComponent(c.sid)}/IncomingPhoneNumbers`, { form: { PhoneNumber: phoneNumber, FriendlyName: friendlyName } });
  if (!r.ok) return r;
  const caps = (r.data?.capabilities || {}) as { voice?: boolean; sms?: boolean };
  return { ok: true, data: { sid: str(r.data?.sid), phoneNumber: str(r.data?.phone_number), friendlyName: str(r.data?.friendly_name), country: str(r.data?.country), region: "", voice: caps.voice !== false, sms: !!caps.sms } };
}

export async function connectCall(c: ExotelCreds, p: { from: string; to: string; callerId: string; record: boolean; timeLimit?: number; timeOut?: number; statusCallback?: string; customField?: string }): Promise<ExotelResult<ExotelCall>> {
  const r = await request<{ Call?: RawCall }>(c, `/v1/Accounts/${encodeURIComponent(c.sid)}/Calls/connect.json`, {
    form: {
      From: p.from, To: p.to, CallerId: p.callerId, CallType: "trans",
      Record: p.record ? "true" : "false", RecordingChannels: p.record ? "dual" : undefined,
      TimeLimit: p.timeLimit ? String(p.timeLimit) : undefined, TimeOut: p.timeOut ? String(p.timeOut) : undefined,
      StatusCallback: p.statusCallback, StatusCallbackEvents: p.statusCallback ? ["answered", "terminal"] : undefined,
      StatusCallbackContentType: p.statusCallback ? "application/json" : undefined,
      CustomField: p.customField,
    },
  });
  if (!r.ok) return r;
  if (!r.data?.Call?.Sid) return { ok: false, status: 502, error: "The calling provider didn't return a call id." };
  return { ok: true, data: mapCall(r.data.Call) };
}

export async function callDetails(c: ExotelCreds, sid: string): Promise<ExotelResult<ExotelCall>> {
  const r = await request<{ Call?: RawCall }>(c, `/v1/Accounts/${encodeURIComponent(c.sid)}/Calls/${encodeURIComponent(sid)}.json`, { query: { details: "true" } });
  if (!r.ok) return r;
  if (!r.data?.Call) return { ok: false, status: 404, error: "Call not found." };
  return { ok: true, data: mapCall(r.data.Call) };
}

const offsetMin = (region: ExotelRegion) => (region === "sg" ? 480 : 330);
const offsetStr = (region: ExotelRegion) => (region === "sg" ? "+08:00" : "+05:30");

const fmt = (d: Date, region: ExotelRegion) => new Date(d.getTime() + offsetMin(region) * 60_000).toISOString().slice(0, 19).replace("T", " ");

export async function listCalls(c: ExotelCreds, since: Date, until: Date, after?: string): Promise<ExotelResult<{ calls: ExotelCall[]; next: string }>> {
  const r = await request<{ Calls?: RawCall[]; Metadata?: { NextPageUri?: string | null } | null }>(c, `/v1/Accounts/${encodeURIComponent(c.sid)}/Calls.json`, {
    query: { DateCreated: `gte:${fmt(since, c.region)};lte:${fmt(until, c.region)}`, PageSize: "100", SortBy: "DateCreated:asc", After: after },
  });
  if (!r.ok) return r;
  const nextUri = str(r.data?.Metadata?.NextPageUri);
  const next = nextUri ? new URL(nextUri, "https://x").searchParams.get("After") || "" : "";
  return { ok: true, data: { calls: (r.data?.Calls || []).map(mapCall), next } };
}

export function exotelTime(s: string, region: ExotelRegion = "in"): Date | null {
  const t = String(s || "").trim();
  if (!t) return null;
  const d = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t) ? new Date(`${t.replace(" ", "T")}${offsetStr(region)}`) : new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function fetchRecording(c: ExotelCreds, url: string): Promise<Response | null> {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    const plain = await fetch(u, { signal: AbortSignal.timeout(30_000), cache: "no-store" });
    if (plain.ok) return plain;
    if (!/exotel\.(com|in)$/.test(u.hostname)) return null;
    const authed = await fetch(u, { headers: { Authorization: auth(c) }, signal: AbortSignal.timeout(30_000), cache: "no-store" });
    return authed.ok ? authed : null;
  } catch {
    return null;
  }
}
