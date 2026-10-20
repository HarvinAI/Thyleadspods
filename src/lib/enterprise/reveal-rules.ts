import { normDomain } from "@/lib/enterprise/build-fields";

export type RevealKind = "email" | "phone";

export type RevealInput = {
  name?: string; firstName?: string; lastName?: string; linkedin?: string; title?: string;
  company?: string; domain?: string; employeeCount?: string | number;
};

const SENIOR = /\b(chief|ceo|cto|cfo|coo|cmo|cro|cpo|cio|ciso|cxo|founder|co-?founder|president|vp|svp|evp|vice president|head|director|partner|owner|managing director|general manager|gm)\b/i;

export function linkedinKey(url?: string): string {
  const s = String(url || "").trim().toLowerCase();
  const m = s.match(/linkedin\.com\/(?:in|pub)\/([^/?#\s]+)/);
  return m ? decodeURIComponent(m[1]).replace(/\/+$/, "") : "";
}

export function nameKey(first?: string, last?: string, full?: string): string {
  const f = String(full || `${first || ""} ${last || ""}`).toLowerCase().normalize("NFKD").replace(/[^a-z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (f.length === 0) return "";
  return f.length === 1 ? f[0] : `${f[0]}${f[f.length - 1]}`;
}

export function splitName(input: RevealInput): { first: string; last: string; full: string } {
  const full = String(input.name || `${input.firstName || ""} ${input.lastName || ""}`).trim().replace(/\s+/g, " ");
  const parts = full.split(" ");
  return { first: input.firstName || parts[0] || "", last: input.lastName || (parts.length > 1 ? parts[parts.length - 1] : ""), full };
}

export function contactKeyOf(input: RevealInput): string {
  const li = linkedinKey(input.linkedin);
  if (li) return `li:${li}`;
  const { first, last, full } = splitName(input);
  const nk = nameKey(first, last, full);
  const d = normDomain(input.domain || "");
  return nk && d ? `nm:${nk}@${d}` : "";
}

export function employeeNumber(v?: string | number | null): number {
  if (typeof v === "number") return v;
  const nums = String(v || "").replace(/,/g, "").match(/\d+/g);
  return nums ? Math.max(...nums.map(Number)) : 0;
}

export function isBigSenior(title?: string, employees?: string | number | null): boolean {
  return employeeNumber(employees) >= 1000 && SENIOR.test(String(title || ""));
}

export function costOf(kind: RevealKind, title?: string, employees?: string | number | null): number {
  const big = isBigSenior(title, employees);
  return kind === "email" ? (big ? 3 : 1) : (big ? 18 : 10);
}


export function costLabel(kind: RevealKind, title?: string, employees?: string | number | null): string {
  const low = kind === "email" ? 1 : 10;
  const high = kind === "email" ? 3 : 18;
  if (employeeNumber(employees) > 0) return String(costOf(kind, title, employees));
  return SENIOR.test(String(title || "")) ? `${low}-${high}` : String(low);
}
