import { digest } from "@/lib/crm/crypto";
import type { CrmField, CrmObject, Mapping, Patch, Provider, Values } from "@/lib/crm/types";
import { normalizeDomain } from "@/lib/accounts-domain";

const NOT_A_SITE = new Set(["linkedin.com", "facebook.com", "twitter.com", "x.com", "instagram.com", "youtube.com", "google.com", "sites.google.com", "linktr.ee", "gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "example.com", "test.com", "na.com", "none.com"]);
const FREE_MAIL = /^(gmail|googlemail|yahoo|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|rediffmail|gmx|mail|zoho|yandex|qq|163|126)\./i;

export function siteOf(raw: unknown): string {
  const d = normalizeDomain(String(raw ?? "").trim().split(/[\s;,]+/)[0] || "").split(":")[0];
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,}$/.test(d) && !NOT_A_SITE.has(d) ? d : "";
}

export const emailOf = (raw: unknown) => { const e = String(raw ?? "").trim().toLowerCase(); return /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(e) ? e : ""; };
export const mailSite = (email: string) => { const d = email.split("@")[1] || ""; return d && !FREE_MAIL.test(d) ? siteOf(d) : ""; };

export type HarvinField = { key: string; label: string; managed?: boolean; outOnly?: boolean };

export const COMPANY_KEYS: HarvinField[] = [
  { key: "company_name", label: "Company name" }, { key: "domain", label: "Website" }, { key: "industry", label: "Industry" }, { key: "employee_count", label: "Employee count" },
  { key: "annual_revenue", label: "Annual revenue" }, { key: "city", label: "Headquarters city" }, { key: "country", label: "Country" }, { key: "company_linkedin_url", label: "Company LinkedIn URL" },
  { key: "description", label: "About" }, { key: "founded_year", label: "Founded" }, { key: "category", label: "Category" }, { key: "business_type", label: "Business model" }, { key: "technologies", label: "Technologies" },
  { key: "funding_stage", label: "Funding stage" }, { key: "mau", label: "Website traffic" }, { key: "store_count", label: "Store count" },
  { key: "score", label: "Fit score", managed: true, outOnly: true }, { key: "reason", label: "Fit reason", managed: true, outOnly: true }, { key: "list", label: "Harvin list", managed: true, outOnly: true },
];
export const PERSON_KEYS: HarvinField[] = [
  { key: "first_name", label: "First name" }, { key: "last_name", label: "Last name" }, { key: "email", label: "Work email" }, { key: "phone", label: "Phone" }, { key: "job_title", label: "Job title" },
  { key: "linkedin_url", label: "LinkedIn URL" }, { key: "company_name", label: "Company name" }, { key: "person_city", label: "City" }, { key: "person_state", label: "State" }, { key: "person_country", label: "Country" },
  { key: "list", label: "Harvin list", managed: true, outOnly: true },
];
const LEAD_EXTRA: HarvinField[] = [{ key: "company_domain", label: "Company website" }, { key: "industry", label: "Industry" }, { key: "employee_count", label: "Employee count" }];
export const keysFor = (o: CrmObject): HarvinField[] => (o === "company" ? COMPANY_KEYS : o === "lead" ? [...PERSON_KEYS, ...LEAD_EXTRA] : PERSON_KEYS);

const DEFAULTS: Record<Provider, Mapping> = {
  hubspot: {
    company: { company_name: "name", domain: "domain", industry: "industry", employee_count: "numberofemployees", annual_revenue: "annualrevenue", city: "city", country: "country", company_linkedin_url: "linkedin_company_page", description: "description", founded_year: "founded_year", score: "+new", reason: "+new", list: "+new" },
    contact: { first_name: "firstname", last_name: "lastname", email: "email", phone: "phone", job_title: "jobtitle", linkedin_url: "hs_linkedin_url", company_name: "company", person_city: "city", person_state: "state", person_country: "country" },
  },
  salesforce: {
    company: { company_name: "Name", domain: "Website", industry: "Industry", employee_count: "NumberOfEmployees", annual_revenue: "AnnualRevenue", city: "BillingCity", country: "BillingCountry", description: "Description" },
    contact: { first_name: "FirstName", last_name: "LastName", email: "Email", phone: "Phone", job_title: "Title", person_city: "MailingCity", person_state: "MailingState", person_country: "MailingCountry" },
    lead: { first_name: "FirstName", last_name: "LastName", email: "Email", phone: "Phone", job_title: "Title", company_name: "Company", company_domain: "Website", industry: "Industry", employee_count: "NumberOfEmployees", person_city: "City", person_state: "State", person_country: "Country" },
  },
};
export const LOCKED: Record<Provider, Mapping> = {
  hubspot: { company: { company_name: "name", domain: "domain" }, contact: { first_name: "firstname", last_name: "lastname", email: "email" } },
  salesforce: { company: { company_name: "Name", domain: "Website" }, contact: { first_name: "FirstName", last_name: "LastName", email: "Email" }, lead: { first_name: "FirstName", last_name: "LastName", email: "Email", company_name: "Company" } },
};
export const NEW_FIELD = "+new";
export const mapObjects = (p: Provider): Array<"company" | "contact" | "lead"> => (p === "salesforce" ? ["company", "contact", "lead"] : ["company", "contact"]);
export const mappingFor = (p: Provider, saved: Mapping | undefined, o: "company" | "contact" | "lead"): Record<string, string> => ({ ...DEFAULTS[p][o], ...(saved?.[o] || {}), ...LOCKED[p][o] });

const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const WORDS: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, cr: 1e7, crore: 1e7, lakh: 1e5 };

export function exactNumber(raw: string): number | null {
  const m = raw.trim().toLowerCase().replace(/,/g, "").match(/^[~≈]?\s*(?:usd|us\$|\$|inr|₹|eur|€|£)?\s*(\d+(?:\.\d+)?)\s*([a-z]+)?\+?$/);
  if (!m) return null;
  const by = m[2] ? WORDS[m[2]] : 1;
  return by ? Math.round(Number(m[1]) * by * 100) / 100 : null;
}

export function toCrm(value: string, field: CrmField): string | number | boolean | null {
  const v = value.trim();
  if (!v) return null;
  if (field.type === "number") return exactNumber(v);
  if (field.type === "enum") {
    const want = plain(v);
    const hit = (field.options || []).find((o) => plain(o.value) === want || plain(o.label) === want);
    return hit ? hit.value : null;
  }
  if (field.type === "boolean") return /^(true|yes)$/i.test(v) ? true : /^(false|no)$/i.test(v) ? false : null;
  if (field.type !== "text") return null;
  return field.maxLength && v.length > field.maxLength ? v.slice(0, field.maxLength) : v;
}

export function fromCrm(raw: unknown, field: CrmField | undefined): string {
  if (raw === null || raw === undefined || typeof raw === "object") return "";
  const v = String(raw).trim();
  return field?.type === "enum" ? field.options?.find((o) => o.value === v)?.label || v : v;
}

export function sameValue(a: unknown, b: string | number | boolean): boolean {
  if (a === null || a === undefined) return false;
  if (typeof b === "number") return Number(a) === b;
  return String(a).trim() === String(b).trim();
}

export const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";
export const hashOf = (v: unknown) => digest(JSON.stringify(v)).slice(0, 24);
export const personName = (v: Values) => `${v.first_name || ""} ${v.last_name || ""}`.trim() || v.full_name || "";
export type FieldMap = Record<string, CrmField>;
export type { Patch };
