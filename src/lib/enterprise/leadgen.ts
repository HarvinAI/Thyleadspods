const BASE = (process.env.LEADGEN_API_URL || "https://leadgen-api-124505732717.asia-south1.run.app/api/v1").replace(/\/+$/, "");
const KEY = process.env.LEADGEN_API_KEY || "";

export type LeadgenContact = { name?: string; title?: string; linkedin_url?: string; matched_tier?: string; persona_rank?: number | null; match_type?: string };
export type LeadgenCompany = {
  rank?: number; company_name?: string; domain?: string; score?: number | null; confidence?: string | null; reason?: string | null;
  passed_threshold?: boolean | null; category?: string | null; business_type?: string | null; industry?: string | null;
  employee_count?: string | number | null; location?: string | null; profile_estimated?: boolean | null;
  company_linkedin?: string | null; linkedin_source?: string | null; contact_status?: string; contacts?: LeadgenContact[];
  annual_revenue?: string | null; monthly_visits?: number | null; mau_note?: string | null;
};
export type LeadgenJob = {
  job_id: string; status: "processing" | "success" | "partial" | "error"; progress_message?: string; message?: string;
  summary?: Record<string, unknown>; results?: LeadgenCompany[]; companies?: LeadgenCompany[]; errors?: Array<{ layer?: string; error?: string }>;
};

function headers(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (KEY) h["X-API-Key"] = KEY;
  return h;
}

async function call<T>(path: string, init: RequestInit = {}, timeoutMs = 25_000): Promise<{ ok: boolean; status: number; json: T | null; error: string }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${BASE}${path}`, { ...init, headers: { ...headers(), ...(init.headers || {}) }, signal: ctrl.signal, cache: "no-store" });
    const json = (await r.json().catch(() => null)) as T | null;
    const err = json && typeof json === "object" && "error" in json ? (json as { error?: { message?: string } | string }).error : null;
    const msg = typeof err === "string" ? err : err?.message || (r.ok ? "" : `HTTP ${r.status}`);
    return { ok: r.ok, status: r.status, json, error: msg };
  } catch (e) {
    return { ok: false, status: 0, json: null, error: e instanceof Error ? (e.name === "AbortError" ? "The enrichment service did not respond in time." : e.message) : "Network error" };
  } finally {
    clearTimeout(t);
  }
}

export async function startFlow(flow: "fresh-search" | "score-and-leads" | "leads" | "discover" | "mau", body: Record<string, unknown>) {
  const r = await call<{ job_id?: string; input?: Record<string, unknown> }>(`/flows/${flow}`, { method: "POST", body: JSON.stringify(body) });
  if (r.status !== 202 || !r.json?.job_id) {
    const code = (r.json as { error?: { code?: string } } | null)?.error?.code;
    return { jobId: "", error: r.error || "Could not start the job.", busy: r.status === 409 || r.status === 429 || (r.status === 503 && code === "job_start_failed") };
  }
  return { jobId: r.json.job_id, error: "", busy: false };
}

export async function jobStatus(jobId: string) {
  return call<LeadgenJob>(`/jobs/${encodeURIComponent(jobId)}`);
}

export async function jobResults(jobId: string) {
  return call<LeadgenJob>(`/jobs/${encodeURIComponent(jobId)}/results`, {}, 60_000);
}

export async function health() {
  return call<{ status?: string; busy?: boolean; limits?: Record<string, number> }>("/health", {}, 10_000);
}

export async function monthlyVisits(companies: Array<{ company_name: string; domain: string; employees?: string }>) {
  const r = await call<{ results?: Array<{ domain?: string; monthly_visits?: number | null }> }>("/layers/mau", { method: "POST", body: JSON.stringify({ companies }) }, 90_000);
  if (!r.ok || !r.json) return { ok: false, error: r.error || "Website traffic lookup failed", visits: new Map<string, number>() };
  const visits = new Map<string, number>();
  for (const row of r.json.results || []) if (row.domain && typeof row.monthly_visits === "number") visits.set(row.domain, row.monthly_visits);
  return { ok: true, error: "", visits };
}
