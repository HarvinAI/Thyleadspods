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

type RawExp = Exp & { company_linkedin_url?: string; company_domain?: string | null; company_website?: string; job_description?: string | null; job_duration_months?: number | null; job_contract_type?: string | null; job_work_arrangement?: string | null; job_location?: Loc | null };
type RawPerson = Omit<Person, "experiences" | "education" | "location"> & {
  first_name?: string; last_name?: string; full_name?: string; name?: string; about_me?: string | null; linkedin_url?: string;
  location?: Loc & { continent?: string | null; postal_code?: string | null; street_address?: string | null };
  experiences?: RawExp[]; education?: Array<{ school_name?: string; degree?: string; start_date?: string | null; end_date?: string | null }>;
};
type RawCompany = Company & { linkedin_url?: string; website?: string; hq?: { city?: string; state?: string; country_name?: string; region?: string; continent?: string }; mx?: Array<{ priority?: number; host?: string }> };

export type BlitzJob = { company: string; title: string; companyLinkedin: string; domain: string; description: string; start: string; end: string; current: boolean; months: number; contract: string; arrangement: string; location: string };
export type BlitzCompanyProfile = { name: string; linkedin: string; about: string; specialties: string[]; industry: string; type: string; size: string; revenue: string; employeesOnLinkedin: number; followers: number; founded: number; hq: string; region: string; domain: string; website: string; emailProvider: string };
export type BlitzProfile = {
  first: string; last: string; name: string; headline: string; about: string; linkedin: string; location: string; continent: string; connections: number; photo: string;
  jobs: BlitzJob[]; education: Array<{ school: string; degree: string; start: string; end: string }>; skills: string[]; certifications: string[];
  company: BlitzCompanyProfile | null;
};

const placeOf = (l?: Loc | null) => (l ? [l.city, l.state_code, l.country_code ? countryName(l.country_code) : ""].filter(Boolean).join(", ") : "");
const words = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

function mailProvider(mx?: Array<{ host?: string }>): string {
  const hosts = (mx || []).map((m) => String(m.host || "").toLowerCase()).join(" ");
  if (!hosts) return "";
  if (/google|googlemail/.test(hosts)) return "Google Workspace";
  if (/outlook|microsoft/.test(hosts)) return "Microsoft 365";
  if (/zoho/.test(hosts)) return "Zoho Mail";
  if (/pphosted|proofpoint/.test(hosts)) return "Proofpoint";
  if (/mimecast/.test(hosts)) return "Mimecast";
  if (/secureserver/.test(hosts)) return "GoDaddy";
  return String((mx || [])[0]?.host || "");
}

function cleanCompany(c: RawCompany, li: string): BlitzCompanyProfile {
  return {
    name: words(c.name), linkedin: words(c.linkedin_url || li), about: words(c.about),
    specialties: (Array.isArray(c.specialties) ? c.specialties : String(c.specialties || "").split(",")).map(words).filter(Boolean),
    industry: words(c.industry), type: words(c.type), size: words(c.size), revenue: words(c.revenue_range),
    employeesOnLinkedin: Number(c.employees_on_linkedin) || 0, followers: Number(c.followers) || 0, founded: Number(c.founded_year) || 0,
    hq: [c.hq?.city, c.hq?.state, c.hq?.country_name].filter(Boolean).join(", "), region: words(c.hq?.region),
    domain: normalizeDomain(String(c.domain || c.website || "")), website: words(c.website), emailProvider: mailProvider(c.mx),
  };
}

const PROFILE_TTL = 6 * 3_600_000;
const profileCache = new Map<string, { at: number; value: Promise<BlitzProfile | null> }>();

export function blitzProfile(linkedinUrl: string): Promise<BlitzProfile | null> {
  const url = String(linkedinUrl || "").trim();
  const slug = (url.match(/linkedin\.com\/in\/([^/?#]+)/i)?.[1] || "").toLowerCase();
  if (!slug) return Promise.resolve(null);
  const hit = profileCache.get(slug);
  if (hit && Date.now() - hit.at < PROFILE_TTL) return hit.value;
  const value = loadProfile(/^https?:/i.test(url) ? url : `https://${url}`);
  profileCache.set(slug, { at: Date.now(), value });
  if (profileCache.size > 2000) profileCache.delete(profileCache.keys().next().value as string);
  void value.then((v) => { if (!v) profileCache.delete(slug); });
  return value;
}

async function loadProfile(url: string): Promise<BlitzProfile | null> {
  const j = await call<{ found?: boolean; person?: RawPerson | null }>("/enrichment/person", { person_linkedin_url: url });
  const p = j?.found ? j.person : null;
  if (!p) return null;
  const exps = (p.experiences || []).slice().sort((a, b) => Number(!!b.job_is_current) - Number(!!a.job_is_current) || ts(b.job_start_date) - ts(a.job_start_date));
  const cur = exps.find((e) => e.job_is_current) || exps[0];
  const full = words(p.full_name || p.name || `${p.first_name || ""} ${p.last_name || ""}`);
  const parts = full.split(" ");
  const companyLi = String(cur?.company_linkedin_url || "");
  let company: BlitzCompanyProfile | null = null;
  if (/linkedin\.com\/company\//i.test(companyLi)) {
    const c = await call<{ found?: boolean; company?: RawCompany | null }>("/enrichment/company", { company_linkedin_url: companyLi });
    if (c?.found && c.company) company = cleanCompany(c.company, companyLi);
  }
  const jobs: BlitzJob[] = exps.map((e) => ({
    company: words(e.company_name), title: words(e.job_title), companyLinkedin: words(e.company_linkedin_url),
    domain: normalizeDomain(String(e.company_domain || e.company_website || "")) || (e === cur && company ? company.domain : ""),
    description: String(e.job_description || "").trim(), start: month(e.job_start_date), end: e.job_is_current ? "" : month(e.job_end_date),
    current: !!e.job_is_current, months: Number(e.job_duration_months) || 0, contract: words(e.job_contract_type), arrangement: words(e.job_work_arrangement),
    location: placeOf(e.job_location),
  }));
  const loc = p.location || {};
  const place = joinPlace(await placeParts(loc).catch(() => ({ city: "", state: "", country: "" }))) || placeOf(loc);
  return {
    first: words(p.first_name || parts[0]), last: words(p.last_name || (parts.length > 1 ? parts[parts.length - 1] : "")), name: full,
    headline: words(p.headline), about: String(p.about_me || "").trim(), linkedin: words(p.linkedin_url || url),
    location: place, continent: words(loc.continent), connections: Number(p.connections_count) || 0,
    photo: p.profile_picture_url && /^https?:\/\//i.test(p.profile_picture_url) ? p.profile_picture_url : "",
    jobs,
    education: (p.education || []).filter((e) => e.school_name).map((e) => ({ school: words(e.school_name), degree: words(e.degree), start: month(e.start_date), end: month(e.end_date) })),
    skills: (p.skills || []).map((s) => words(typeof s === "string" ? s : (s as { name?: string })?.name)).filter(Boolean),
    certifications: (p.certifications || []).map((c) => words(typeof c === "string" ? c : c?.name)).filter(Boolean),
    company,
  };
}

export type MappedPerson = { first: string; last: string; name: string; title: string; company: string; companyLinkedin: string; domain: string; headline: string; location: string; photo: string };

export async function blitzMapPerson(linkedinUrl: string): Promise<MappedPerson | null> {
  const p = await blitzProfile(linkedinUrl);
  if (!p) return null;
  const cur = p.jobs.find((j) => j.current) || p.jobs[0];
  return {
    first: p.first, last: p.last, name: p.name, title: cur?.title || "", company: cur?.company || "",
    companyLinkedin: cur?.companyLinkedin || "", domain: cur?.domain || p.company?.domain || "",
    headline: p.headline, location: p.location, photo: p.photo,
  };
}
