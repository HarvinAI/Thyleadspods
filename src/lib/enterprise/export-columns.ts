import * as XLSX from "xlsx";
import { ACCOUNT_FIELDS, LEAD_FIELDS } from "@/lib/enterprise/build-fields";
import { csvOf } from "@/lib/enterprise/sdr-book";

export type Col = { key: string; label: string };
export type Cell = string | number;
export type Rec = Record<string, unknown>;

const VENDOR_KEY_RX = /smartlead|frejun|blitz|pipecorn|gemini|apollo|instantly|heyreach|serpapi/i;
const VENDOR_VALUE_RX = /^(smartlead|frejun|blitz|pipecorn|gemini|apollo|instantly|heyreach|serpapi)(\.(io|ai|com|co))?$/i;
const INTERNAL_KEY_RX = /^(_|id$|row.?id$|lead.?id$|account.?id$|project.?id$|score.?(reason|confidence|dat|edat)|photo|avatar|raw|payload|json|imported.?at$)/i;

export const slug = (v: string) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

export function cellOf(v: unknown, scrub = false): Cell {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? v : "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : "";
  if (Array.isArray(v)) return v.map((x) => cellOf(x, scrub)).filter((x) => x !== "").join("; ");
  if (typeof v === "object") return "";
  const s = String(v).trim();
  if (s.startsWith("{") && s.endsWith("}")) return "";
  return scrub && VENDOR_VALUE_RX.test(s) ? "" : s;
}

const ACCOUNT_CORE_KEYS = ["company_name", "domain", "website", "company_linkedin_url"];
export const ACCOUNT_CORE: Col[] = [
  { key: "company_name", label: "Company" }, { key: "domain", label: "Domain" }, { key: "website", label: "Website" }, { key: "company_linkedin_url", label: "Company LinkedIn" },
];
export const ACCOUNT_ENRICH: Col[] = ACCOUNT_FIELDS.filter((f) => !ACCOUNT_CORE_KEYS.includes(f.key)).map((f) => ({ key: f.key, label: f.label }));

const PERSON_CORE_KEYS = ["full_name", "first_name", "last_name", "job_title", "seniority", "email", "phone", "linkedin_url", "company_name", "company_domain"];
export const PERSON_CORE: Col[] = [
  { key: "full_name", label: "Full Name" }, { key: "first_name", label: "First Name" }, { key: "last_name", label: "Last Name" },
  { key: "job_title", label: "Title" }, { key: "seniority", label: "Seniority" },
];
export const PERSON_CONTACT: Col[] = [{ key: "email", label: "Email" }, { key: "phone", label: "Phone" }, { key: "linkedin_url", label: "LinkedIn" }];
export const PERSON_PROFILE: Col[] = LEAD_FIELDS.filter((f) => !PERSON_CORE_KEYS.includes(f.key)).map((f) => ({ key: f.key, label: f.label }));
export const PERSON_PROFILE_KEYS = PERSON_PROFILE.map((c) => c.key);

export function companyLabels(cols: Col[]): Col[] {
  return cols.map((c) => ({ key: c.key, label: /^company\b/i.test(c.label) ? c.label : `Company ${c.label}` }));
}

export function prefixLabels(cols: Col[], prefix: string, only?: string[]): Col[] {
  return cols.map((c) => (!only || only.includes(c.key) ? { key: c.key, label: `${prefix} ${c.label}` } : c));
}

const DUPES: Record<string, string> = {
  name: "full_name", contact_name: "full_name", lead_name: "full_name", company: "company_name", account: "company_name", account_name: "company_name",
  company_website: "domain", company_domain: "domain", website_url: "website", title: "job_title", designation: "job_title",
  linkedin: "linkedin_url", contact_linkedin: "linkedin_url", linkedin_profile_url: "linkedin_url", linkedin_profile: "linkedin_url", person_linkedin: "linkedin_url", profile_url: "linkedin_url", phone_number: "phone", mobile: "phone", email_address: "email", contact_email: "email", work_email: "email",
};

export function takenSlugs(...groups: Col[][]): Set<string> {
  const out = new Set<string>();
  for (const g of groups) for (const c of g) { out.add(slug(c.key)); out.add(slug(c.label)); }
  for (const [dupe, key] of Object.entries(DUPES)) if (out.has(key)) out.add(dupe);
  if (out.has("company_linkedin_url") && !out.has("linkedin_url")) for (const k of ["linkedin", "linkedin_url", "company_linkedin", "linkedin_company_url"]) out.add(k);
  return out;
}

function humanize(key: string): string {
  const k = String(key || "").trim();
  if (/[A-Z\s]/.test(k) || !/[_-]/.test(k)) return k.charAt(0).toUpperCase() + k.slice(1);
  return k.split(/[_-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

export function extraColsOf(raws: Array<Rec | undefined>, taken: Set<string>, ns: string): Col[] {
  const out: Col[] = [];
  const seen = new Set<string>();
  for (const raw of raws) {
    for (const [k, v] of Object.entries(raw || {})) {
      if (seen.has(k)) continue;
      const s = slug(k);
      if (!s || taken.has(s) || INTERNAL_KEY_RX.test(k) || VENDOR_KEY_RX.test(k)) continue;
      if (cellOf(v, true) === "") continue;
      seen.add(k);
      out.push({ key: `${ns}${k}`, label: humanize(k) });
    }
  }
  return out;
}

export function extraValues(raw: Rec | undefined, ns: string): Rec {
  const out: Rec = {};
  for (const [k, v] of Object.entries(raw || {})) out[`${ns}${k}`] = cellOf(v, true);
  return out;
}

export function headOf(cols: Col[]): string[] {
  const used = new Map<string, number>();
  return cols.map((c) => {
    const n = (used.get(c.label) || 0) + 1;
    used.set(c.label, n);
    return n === 1 ? c.label : `${c.label} ${n}`;
  });
}

export function cellsOf(cols: Col[], rec: Rec): Cell[] {
  return cols.map((c) => cellOf(rec[c.key]));
}

export function exportFile(head: string[], body: Cell[][], format: "csv" | "xlsx", baseName: string, sheetName: string): { body: Buffer | string; type: string; name: string } {
  if (format === "xlsx") {
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return { body: buf, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name: `${baseName}.xlsx` };
  }
  return { body: csvOf(head, body), type: "text/csv; charset=utf-8", name: `${baseName}.csv` };
}
