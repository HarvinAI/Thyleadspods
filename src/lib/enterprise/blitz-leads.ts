import { countryCode } from "@/lib/enterprise/countries";
import { normalizeDomain } from "@/lib/accounts-domain";
import type { LeadgenCompany, LeadgenContact } from "@/lib/enterprise/leadgen";

const BASE = "https://api.blitz-api.ai/v2";
const POOL = 8;
const NOISE = ["intern", "internship", "trainee", "assistant", "student", "apprentice"];

export const blitzLeadsReady = () => !!(process.env.BLITZ_API_KEY || "").trim();

async function post<T>(path: string, body: Record<string, unknown>, ms = 20_000): Promise<{ status: number; json: T | null }> {
  const key = (process.env.BLITZ_API_KEY || "").trim();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), ms);
      const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": key }, body: JSON.stringify(body), signal: ctrl.signal }).finally(() => clearTimeout(timer));
      if (r.status === 429 || r.status === 503) { await new Promise((res) => setTimeout(res, 800 * (attempt + 1))); continue; }
      return { status: r.status, json: r.ok ? ((await r.json().catch(() => null)) as T | null) : null };
    } catch {
      await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
    }
  }
  return { status: 0, json: null };
}

type Person = { full_name?: string; first_name?: string; last_name?: string; linkedin_url?: string; headline?: string; experiences?: Array<{ job_title?: string; job_is_current?: boolean }> };

const norm = (v: string) => ` ${String(v || "").toLowerCase().replace(/vice president/g, "vp").replace(/\bof\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim()} `;

export function titleMatches(title: string, wanted: string[]): boolean {
  const t = norm(title);
  return wanted.some((w) => norm(w).trim() && t.includes(norm(w)));
}

function uniq(list: string[], max = 50): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const t = String(raw || "").replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

const titleOf = (p: Person) => String(p.experiences?.find((e) => e.job_is_current)?.job_title || p.experiences?.[0]?.job_title || String(p.headline || "").split("|")[0] || "").trim();
const nameOf = (p: Person) => String(p.full_name || `${p.first_name || ""} ${p.last_name || ""}`).replace(/\s+/g, " ").trim();

export async function companyLinkedin(domain: string): Promise<string> {
  const d = normalizeDomain(domain);
  if (!d) return "";
  const r = await post<{ found?: boolean; company_linkedin_url?: string }>("/enrichment/domain-to-linkedin", { domain: d });
  return r.json?.found ? String(r.json.company_linkedin_url || "") : "";
}

export type BlitzLeadQuery = { titles: string[]; fallbacks: Record<string, string[]>; locations: string[]; cap: number };

async function searchCompany(li: string, q: BlitzLeadQuery, need: number): Promise<LeadgenContact[]> {
  const countries = uniq(q.locations.map((l) => countryCode(l)).filter(Boolean), 10);
  const location = countries.length ? { country_code: { include: countries } } : undefined;
  const exact = uniq(q.titles);
  const wider = uniq(Object.values(q.fallbacks || {}).flat()).filter((t) => !exact.some((e) => e.toLowerCase() === t.toLowerCase()));
  const tier = (include: string[]) => ({ include_title: include, exclude_title: NOISE, ...(location ? { location } : {}) });
  const cascade = [exact, wider].filter((x) => x.length).map(tier);
  const out: LeadgenContact[] = [];
  const seen = new Set<string>();
  const add = (p: Person) => {
    const title = titleOf(p);
    const level = titleMatches(title, exact) ? "exact" : titleMatches(title, wider) ? "fallback" : "";
    if (!level) return;
    const linkedin = String(p.linkedin_url || "").trim();
    const name = nameOf(p);
    const k = (linkedin || name).toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push({ name, title, linkedin_url: linkedin, matched_tier: level, persona_rank: 0, match_type: "blitz" });
  };
  if (cascade.length) {
    const r = await post<{ results?: Array<{ person?: Person }> }>("/search/waterfall-icp-keyword", { company_linkedin_url: li, cascade, max_results: Math.min(100, need * 3) });
    for (const x of r.json?.results || []) if (x.person) add(x.person);
  }
  const rank = (c: LeadgenContact) => {
    const i = exact.findIndex((t) => titleMatches(c.title || "", [t]));
    if (i >= 0) return i;
    const j = exact.findIndex((t) => titleMatches(c.title || "", q.fallbacks?.[t] || []));
    return j >= 0 ? exact.length + j : exact.length * 2;
  };
  const picked = out.sort((a, b) => rank(a) - rank(b)).slice(0, need);
  picked.forEach((c, i) => { c.persona_rank = i + 1; });
  return picked;
}

export async function blitzFindLeads(companies: Array<{ domain: string; name: string; linkedin?: string; need: number }>, q: BlitzLeadQuery, onProgress?: (done: number) => void): Promise<LeadgenCompany[]> {
  const results: LeadgenCompany[] = new Array(companies.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < companies.length) {
      const i = next++;
      const c = companies[i];
      let li = String(c.linkedin || "").trim();
      if (!/linkedin\.com\/company\//i.test(li)) li = await companyLinkedin(c.domain);
      const contacts = li && c.need > 0 ? await searchCompany(li, q, c.need) : [];
      results[i] = { domain: c.domain, company_name: c.name, company_linkedin: li || null, linkedin_source: li ? "blitz" : null, contact_status: contacts.length ? "found" : "no_contacts", contacts };
      done += 1;
      if (onProgress && done % 10 === 0) onProgress(done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(POOL, companies.length) }, worker));
  return results;
}
