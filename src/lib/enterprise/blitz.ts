import { countryName } from "@/lib/enterprise/countries";
import { joinPlace, placeParts } from "@/lib/enterprise/places";
import { rememberPhoto } from "@/lib/enterprise/photos";
import { normalizeDomain } from "@/lib/accounts-domain";

const BASE = "https://api.blitz-api.ai/v2";

async function call<T>(path: string, body: Record<string, unknown>, ms = 20_000): Promise<T | null> {
  const key = (process.env.BLITZ_API_KEY || "").trim();
  if (!key) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": key }, body: JSON.stringify(body), signal: ctrl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) return null;
    return (await r.json().catch(() => null)) as T | null;
  } catch {
    return null;
  }
}

export const blitzReady = () => !!(process.env.BLITZ_API_KEY || "").trim();

type Loc = { city?: string | null; state_code?: string | null; country_code?: string | null };
type Exp = { company_name?: string; job_title?: string; job_start_date?: string | null; job_end_date?: string | null; job_is_current?: boolean };
type Person = {
  headline?: string; location?: Loc; connections_count?: number; experiences?: Exp[]; profile_picture_url?: string | null;
  education?: Array<{ school_name?: string; degree?: string; end_date?: string | null }>; skills?: unknown[]; certifications?: Array<{ name?: string } | string>;
};
type Company = {
  name?: string; about?: string; specialties?: string[] | string | null; industry?: string; type?: string; size?: string; employees_on_linkedin?: number;
  followers?: number; founded_year?: number; hq?: { city?: string; state?: string; country_name?: string }; domain?: string; revenue_range?: string | null;
};

export const LEAD_PROFILE_KEYS = ["headline", "person_city", "person_state", "person_country", "person_location", "current_role_since", "company_since", "job_change", "last_company", "last_title", "education", "skills", "certifications", "connections"] as const;
export const ACCOUNT_PROFILE_KEYS = ["description", "company_type", "founded_year", "linkedin_employees", "linkedin_followers", "specialties"] as const;

const month = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "";
};
const ts = (iso?: string | null) => { const n = iso ? Date.parse(iso) : NaN; return Number.isFinite(n) ? n : 0; };

export function personFields(p: Person): Record<string, string> {
  const out: Record<string, string> = {};
  const exps = (p.experiences || []).slice().sort((a, b) => ts(b.job_start_date) - ts(a.job_start_date));
  const current = exps.find((e) => e.job_is_current) || exps[0];
  const previous = exps.find((e) => e !== current && !e.job_is_current && e.company_name && e.company_name !== current?.company_name);
  if (p.headline) out.headline = p.headline;
  if (p.profile_picture_url && /^https?:\/\//i.test(p.profile_picture_url)) out.photo_url = p.profile_picture_url;
  const loc = p.location || {};
  const place = [loc.city, loc.state_code, loc.country_code ? countryName(loc.country_code) : ""].filter(Boolean).join(", ");
  if (place) out.person_location = place;
  if (current?.job_start_date) out.current_role_since = month(current.job_start_date);
  if (current?.company_name) {
    const same = (e: (typeof exps)[number]) => String(e.company_name || "").trim().toLowerCase() === String(current.company_name || "").trim().toLowerCase();
    let i = exps.indexOf(current);
    while (i + 1 < exps.length && same(exps[i + 1])) i += 1;
    if (exps[i]?.job_start_date) out.company_since = month(exps[i].job_start_date);
  }
  if (current?.job_start_date && Date.now() - ts(current.job_start_date) < 183 * 86_400_000) out.job_change = `Joined ${current.company_name || "a new company"} in ${month(current.job_start_date)}`;
  if (previous?.company_name) out.last_company = previous.company_name;
  if (previous?.job_title) out.last_title = previous.job_title;
  const edu = (p.education || []).filter((e) => e.school_name).map((e) => [e.degree, e.school_name].filter(Boolean).join(", "));
  if (edu.length) out.education = edu.slice(0, 3).join("; ");
  const skills = (p.skills || []).map((s) => (typeof s === "string" ? s : String((s as { name?: string })?.name || ""))).filter(Boolean);
  if (skills.length) out.skills = skills.slice(0, 12).join(", ");
  const certs = (p.certifications || []).map((c) => (typeof c === "string" ? c : c?.name || "")).filter(Boolean);
  if (certs.length) out.certifications = certs.slice(0, 6).join(", ");
  if (typeof p.connections_count === "number") out.connections = p.connections_count.toLocaleString("en-US");
  return out;
}

export function companyFields(c: Company): Record<string, string> {
  const out: Record<string, string> = {};
  if (c.about) out.description = c.about.replace(/\s+/g, " ").slice(0, 600);
  if (c.type) out.company_type = c.type;
  if (c.founded_year) out.founded_year = String(c.founded_year);
  if (typeof c.employees_on_linkedin === "number") out.linkedin_employees = c.employees_on_linkedin.toLocaleString("en-US");
  if (typeof c.followers === "number") out.linkedin_followers = c.followers.toLocaleString("en-US");
  const spec = Array.isArray(c.specialties) ? c.specialties.join(", ") : String(c.specialties || "");
  if (spec) out.specialties = spec.slice(0, 300);
  if (c.industry) out.industry = c.industry;
  if (c.size) out.employee_count = c.size;
  if (c.hq?.city || c.hq?.country_name) out.location = [c.hq?.city, c.hq?.state, c.hq?.country_name].filter(Boolean).join(", ");
  if (c.hq?.country_name) out.country = c.hq.country_name;
  if (c.revenue_range) out.annual_revenue = c.revenue_range;
  return out;
}

export async function blitzPerson(linkedinUrl: string): Promise<Record<string, string> | null> {
  const url = String(linkedinUrl || "").trim();
  if (!/linkedin\.com\/in\//i.test(url)) return null;
  const j = await call<{ found?: boolean; person?: Person | null }>("/enrichment/person", { person_linkedin_url: /^https?:/i.test(url) ? url : `https://${url}` });
  if (!j?.found || !j.person) return null;
  const out = personFields(j.person);
  const parts = await placeParts(j.person.location);
  const place = joinPlace(parts);
  if (place) out.person_location = place; else delete out.person_location;
  if (parts.city) out.person_city = parts.city;
  if (parts.state) out.person_state = parts.state;
  if (parts.country) out.person_country = parts.country;
  if (out.photo_url) await rememberPhoto(url, out.photo_url).catch(() => undefined);
  return out;
}

export async function blitzCompany(domain: string, linkedinUrl?: string): Promise<Record<string, string> | null> {
  let li = String(linkedinUrl || "").trim();
  if (!/linkedin\.com\/company\//i.test(li)) {
    const d = normalizeDomain(domain);
    if (!d) return null;
    const m = await call<{ found?: boolean; company_linkedin_url?: string }>("/enrichment/domain-to-linkedin", { domain: d });
    li = m?.found ? String(m.company_linkedin_url || "") : "";
    if (!li) return null;
  }
  const j = await call<{ found?: boolean; company?: Company | null }>("/enrichment/company", { company_linkedin_url: li });
  if (!j?.found || !j.company) return null;
  return { ...companyFields(j.company), company_linkedin_url: li };
}
