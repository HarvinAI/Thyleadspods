const BASE = "https://app.pipecorn.com/api/v2";

export type PipecornKind = "email" | "phone";
export type PipecornResult = { status: "pending" | "found" | "not_found" | "error"; value: string; detail: string; error: string };

const key = () => (process.env.PIPECORN_API_KEY || "").trim();
export const pipecornReady = () => !!key();

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<{ ok: boolean; status: number; json: T | null }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: { "X-API-KEY": key(), "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
      cache: "no-store",
    });
    const json = (await r.json().catch(() => null)) as T | null;
    return { ok: r.ok, status: r.status, json };
  } catch {
    return { ok: false, status: 0, json: null };
  } finally {
    clearTimeout(t);
  }
}

type Enrichment = {
  enrichment_id?: string; status?: string; email?: string | null; email_status?: string | null;
  phone?: Array<string | { number?: string; phone?: string }> | string | null;
  phone_details?: Array<{ number?: string; phone?: string; type?: string; phone_type?: string }> | null;
  message?: string; error?: string;
};

export async function pipecornStart(kind: PipecornKind, input: { first: string; last: string; domain?: string; company?: string; linkedin?: string }): Promise<{ id: string; error: string }> {
  if (!pipecornReady()) return { id: "", error: "not configured" };
  if (!input.linkedin && !(input.first && (input.domain || input.company))) return { id: "", error: "not enough to search" };
  const body: Record<string, unknown> = { firstname: input.first || "", lastname: input.last || "", enrichment_type: [kind] };
  if (input.domain) body.domain = input.domain;
  if (input.company) body.company_name = input.company;
  if (input.linkedin && /linkedin\.com\/in\//i.test(input.linkedin)) body.linkedin_url = /^https?:\/\//i.test(input.linkedin) ? input.linkedin : `https://${input.linkedin.replace(/^\/+/, "")}`;
  const r = await call<Enrichment>("POST", "/contacts/single_enrich", body);
  if (!r.ok || !r.json?.enrichment_id) return { id: "", error: r.json?.message || r.json?.error || `Pipecorn ${r.status || "unreachable"}` };
  return { id: r.json.enrichment_id, error: "" };
}

const phoneOf = (j: Enrichment) => {
  const details = (j.phone_details || []).map((p) => ({ n: String(p.number || p.phone || ""), t: String(p.type || p.phone_type || "").toLowerCase() })).filter((p) => /\d{6,}/.test(p.n.replace(/\D/g, "")));
  const mobile = details.find((p) => /mobile|cell/.test(p.t)) || details[0];
  if (mobile) return mobile.n;
  const list = Array.isArray(j.phone) ? j.phone : j.phone ? [j.phone] : [];
  const first = list.map((p) => (typeof p === "string" ? p : String(p?.number || p?.phone || ""))).find((n) => /\d{6,}/.test(n.replace(/\D/g, "")));
  return first || "";
};

export async function pipecornResult(id: string, kind: PipecornKind): Promise<PipecornResult> {
  const r = await call<Enrichment>("GET", `/contacts/${encodeURIComponent(id)}`);
  if (!r.ok || !r.json) return { status: "error", value: "", detail: "", error: `Pipecorn ${r.status || "unreachable"}` };
  const j = r.json;
  const status = String(j.status || "").toLowerCase();
  if (/pending|processing|queued|running|in_progress/.test(status)) return { status: "pending", value: "", detail: "", error: "" };
  if (kind === "email") {
    const email = String(j.email || "").trim();
    const st = String(j.email_status || "").toLowerCase();
    if (email && /@/.test(email) && !/undeliverable|invalid|unavailable/.test(st)) return { status: "found", value: email, detail: st || "unknown", error: "" };
    return { status: "not_found", value: "", detail: "", error: "" };
  }
  const phone = phoneOf(j);
  return phone ? { status: "found", value: phone, detail: "", error: "" } : { status: "not_found", value: "", detail: "", error: "" };
}
