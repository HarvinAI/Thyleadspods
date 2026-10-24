import ContactDirectory from "@/lib/models/contact-directory";
import { normalizeDomain } from "@/lib/accounts-domain";
import { deriveRegion, seniorityOf, type Lead } from "@/lib/enterprise/inbound/fields";
import { contactKeyOf, upsertContact } from "@/lib/enterprise/reveal";

type ApolloOrg = { name?: string; primary_domain?: string; estimated_num_employees?: number; industry?: string; annual_revenue?: number; country?: string; state?: string; city?: string; linkedin_url?: string };
type ApolloPerson = { name?: string; first_name?: string; last_name?: string; title?: string; seniority?: string; linkedin_url?: string; city?: string; state?: string; country?: string; organization?: ApolloOrg | null };

export type LeadLookup = { lead: Lead; filled: string[]; source: string; error: string };

const LABELS: Record<string, string> = {
  title: "job title", linkedin: "LinkedIn", company: "company", domain: "company domain", employees: "company size", industry: "industry",
  revenue: "annual revenue", country: "country", state: "state", region: "region", seniority: "seniority",
};

const tokens = (s: string) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z\s]/g, " ").split(/\s+/).filter((t) => t.length > 1);

export function samePerson(leadName: string, p: { name?: string; first_name?: string; last_name?: string }): boolean {
  const a = tokens(leadName);
  const first = tokens(p.first_name || "")[0] || tokens(p.name || "")[0] || "";
  const last = tokens(p.last_name || "").pop() || (tokens(p.name || "").length > 1 ? tokens(p.name || "").pop() : "") || "";
  if (a.length === 0 || !first) return false;
  if (a.length === 1) return a[0] === first;
  return a.includes(first) && (!last || a.includes(last));
}

let orgBlocked = false;
const orgCache = new Map<string, { at: number; org: ApolloOrg | null }>();
const ORG_TTL = 6 * 3_600_000;

async function apollo<T>(path: string, init: RequestInit): Promise<{ json: T | null; error: string }> {
  const key = (process.env.APOLLO_API_KEY || "").trim();
  if (!key) return { json: null, error: "not configured" };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12_000);
    const r = await fetch(`https://api.apollo.io/api/v1${path}`, {
      ...init, headers: { "Content-Type": "application/json", "X-Api-Key": key, "Cache-Control": "no-cache", ...(init.headers || {}) }, signal: ctrl.signal,
    }).finally(() => clearTimeout(t));
    if (!r.ok) return { json: null, error: `lookup ${r.status}` };
    return { json: (await r.json().catch(() => null)) as T | null, error: "" };
  } catch (e) {
    return { json: null, error: e instanceof Error && e.name === "AbortError" ? "lookup timed out" : "lookup unreachable" };
  }
}

async function orgFor(domain: string): Promise<ApolloOrg | null> {
  if (orgBlocked) return null;
  const hit = orgCache.get(domain);
  if (hit && Date.now() - hit.at < ORG_TTL) return hit.org;
  const { json, error } = await apollo<{ organization?: ApolloOrg | null }>(`/organizations/enrich?domain=${encodeURIComponent(domain)}`, { method: "GET" });
  if (/40[13]/.test(error)) { orgBlocked = true; return null; }
  const org = json?.organization || null;
  orgCache.set(domain, { at: Date.now(), org });
  return org;
}

export async function lookupLead(lead: Lead): Promise<LeadLookup> {
  const out: Lead = { ...lead };
  const filled: string[] = [];
  const set = (k: string, v: unknown) => {
    const s = v == null ? "" : String(v).trim();
    if (!s || String(out[k] || "").trim()) return;
    out[k] = s;
    filled.push(k);
  };
  const domain = normalizeDomain(out.domain || "");
  const parts = String(out.name || "").trim().split(/\s+/);
  const input = { linkedin: out.linkedin || "", name: out.name || "", company: out.company || "", domain, title: out.title || "" };
  const key = contactKeyOf(input);
  let source = "";
  let error = "";

  const or: Array<Record<string, string>> = [];
  if (key) or.push({ key });
  if (out.email) or.push({ email: String(out.email).toLowerCase() });
  if (or.length) {
    const dir = await ContactDirectory.findOne({ $or: or }).lean<{ title?: string; company?: string; employeeCount?: string } | null>().catch(() => null);
    if (dir) {
      set("title", dir.title); set("company", dir.company); set("employees", dir.employeeCount);
      if (filled.length) source = "your contacts";
    }
  }

  let org: ApolloOrg | null = null;
  if (out.email || out.linkedin || (out.name && domain)) {
    const body: Record<string, unknown> = { reveal_personal_emails: false, reveal_phone_number: false };
    if (out.email) body.email = out.email;
    if (out.linkedin) body.linkedin_url = out.linkedin;
    if (parts[0]) body.first_name = parts[0];
    if (parts.length > 1) body.last_name = parts.slice(1).join(" ");
    if (out.name) body.name = out.name;
    if (out.company) body.organization_name = out.company;
    if (domain) body.domain = domain;
    const r = await apollo<{ person?: ApolloPerson | null }>("/people/match", { method: "POST", body: JSON.stringify(body) });
    if (r.error) error = r.error;
    const p = r.json?.person;
    if (p && out.name && samePerson(out.name, p)) {
      set("title", p.title); set("linkedin", p.linkedin_url);
      set("country", p.country); set("state", p.state);
      source = source ? `${source} + Harvin search` : "Harvin search";
    }
    const po = p?.organization || null;
    if (po && domain && normalizeDomain(po.primary_domain || "") === domain) org = po;
  }
  if (!org && domain) org = await orgFor(domain);
  if (org) {
    set("company", org.name); set("domain", normalizeDomain(org.primary_domain || ""));
    set("employees", org.estimated_num_employees); set("industry", org.industry); set("revenue", org.annual_revenue);
    set("country", org.country); set("state", org.state);
    if (!source.includes("Harvin")) source = source ? `${source} + Harvin search` : "Harvin search";
  }
  if (out.title && !out.seniority) set("seniority", seniorityOf(out.title));
  if (!out.region && (out.country || out.state)) set("region", deriveRegion(out.country || "", out.state || ""));

  if (filled.length && key) {
    await upsertContact({ linkedin: out.linkedin, name: out.name, company: out.company, domain: normalizeDomain(out.domain || ""), title: out.title, employeeCount: out.employees || "", source: "inbound" }).catch(() => null);
  }
  return { lead: out, filled, source, error };
}

export const describeFilled = (keys: string[]) => keys.map((k) => LABELS[k] || k).join(", ");
