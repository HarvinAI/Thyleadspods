import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import ProjectAccount from "@/lib/models/project-account";

export type WlItem = { projectId: string; acctKey: string; addedAt?: Date | string | null };
export type WlDoc = {
  _id: unknown;
  projectId?: string;
  name?: string;
  createdBy?: string;
  acctKeys?: string[];
  kind?: string;
  companyId?: string;
  ownerEmail?: string;
  createdByName?: string;
  description?: string;
  starred?: boolean;
  items?: WlItem[];
  icp?: { categories?: string[]; titles?: string[]; refs?: string[] } | null;
  listType?: string;
  captured?: CapturedItem[];
  createdAt?: Date;
  updatedAt?: Date;
};

export type WlType = "accounts" | "people";
export type CapturedItem = { key: string; addedAt?: Date | string | null; data?: Record<string, unknown> };

export const CAPTURED_PREFIX = "ext|";

export function listTypeOf(w: WlDoc): WlType {
  return w.listType === "people" ? "people" : "accounts";
}

export function capturedOf(w: WlDoc): CapturedItem[] {
  return (w.captured || []).filter((c) => c && c.key);
}

export function wlCount(w: WlDoc, me: SdrIdentity): number {
  const captured = capturedOf(w).length;
  return listTypeOf(w) === "people" ? captured : itemsOf(w, me).length + captured;
}

export function parseType(v: unknown): WlType | "" {
  return v === "people" ? "people" : v === "accounts" ? "accounts" : "";
}

export type PaDoc = {
  projectId: string; domain: string; acctKey?: string; company?: string; extras?: Record<string, unknown>;
  leadCount?: number; score?: number | null; signalScore?: number | null; signals?: Record<string, { detected?: boolean }> | null;
  campaignIds?: string[]; inCampaignAt?: Date | null; createdAt?: Date;
};

export const PA_FIELDS = "projectId domain acctKey company extras leadCount score signalScore signals campaignIds inCampaignAt createdAt";

export function isSdrList(w: WlDoc): boolean {
  return !!w.companyId;
}

export function scopeFilter(me: SdrIdentity): Record<string, unknown> {
  return {
    $or: [
      { companyId: me.companyId, kind: { $ne: "starred" }, $or: [{ ownerEmail: me.email }, { "items.projectId": { $in: me.projectIds } }] },
      { projectId: { $in: me.projectIds }, $or: [{ companyId: "" }, { companyId: { $exists: false } }] },
    ],
  };
}

export function inScope(w: WlDoc, me: SdrIdentity): boolean {
  if (w.kind === "starred") return false;
  if (isSdrList(w)) {
    if (w.companyId !== me.companyId) return false;
    return w.ownerEmail === me.email || (w.items || []).some((i) => me.projectIds.includes(i.projectId));
  }
  return me.projectIds.includes(w.projectId || "");
}

export function itemsOf(w: WlDoc, me: SdrIdentity): WlItem[] {
  const raw: WlItem[] = isSdrList(w)
    ? (w.items || [])
    : (w.acctKeys || []).map((k) => ({ projectId: w.projectId || "", acctKey: k, addedAt: w.createdAt || null }));
  return raw.filter((i) => i.acctKey && me.projectIds.includes(i.projectId));
}

export function refOf(projectId: string, acctKey: string): string {
  return `${projectId}|${acctKey}`;
}

export function parseRef(ref: string): { projectId: string; acctKey: string } | null {
  const i = String(ref || "").indexOf("|");
  if (i <= 0) return null;
  return { projectId: ref.slice(0, i), acctKey: ref.slice(i + 1) };
}

export function pick(ex: Record<string, unknown> | undefined, keys: string[]): string {
  if (!ex) return "";
  for (const k of Object.keys(ex)) {
    if (keys.includes(k.toLowerCase().replace(/[^a-z]/g, ""))) {
      const v = String(ex[k] ?? "").trim();
      if (v) return v;
    }
  }
  return "";
}

export function industryOf(ex?: Record<string, unknown>): string {
  return pick(ex, ["industry", "segment", "category", "sector", "vertical", "subcategory"]);
}
export function countryOf(ex?: Record<string, unknown>): string {
  return pick(ex, ["country", "hqcountry", "companycountry", "geography", "geo", "region", "location", "headquarters", "hq"]);
}
export function cityOf(ex?: Record<string, unknown>): string {
  return pick(ex, ["city", "hqcity", "companycity", "location", "headquarters", "hq"]);
}
export function employeesOf(ex?: Record<string, unknown>): string {
  return pick(ex, ["employees", "employeecount", "noofemployees", "numberofemployees", "companysize", "size", "headcount", "employeesize"]);
}
export function techOf(ex?: Record<string, unknown>): string {
  return pick(ex, ["techstack", "technologies", "technology", "tech"]);
}

export function employeesNum(v: string): number {
  const m = String(v || "").replace(/,/g, "").match(/\d+(\.\d+)?/g);
  if (!m) return 0;
  const n = Number(m[m.length - 1]);
  return Number.isFinite(n) ? n : 0;
}

export function wlName(w: WlDoc): string {
  return w.name || "Untitled";
}

export function iso(d: unknown): string | null {
  if (!d) return null;
  const t = new Date(d as string).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailOf(extras: Record<string, string>): string {
  const keyed = Object.entries(extras).find(([k, v]) => /email/i.test(k) && EMAIL_RE.test(String(v || "").trim()));
  if (keyed) return String(keyed[1]).trim().toLowerCase();
  for (const v of Object.values(extras)) { const s = String(v || "").trim(); if (EMAIL_RE.test(s)) return s.toLowerCase(); }
  return "";
}
export function titleOf(extras: Record<string, string>): string {
  if (extras.job_title) return String(extras.job_title).trim();
  const keyed = Object.entries(extras).find(([k]) => /(job.?title|designation|position|^title$|^role$)/i.test(k));
  return keyed ? String(keyed[1] || "").trim() : "";
}
function normLi(v: string): string {
  let s = String(v || "").trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s) && /linkedin\.com/i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  return s;
}
export function linkedinOf(extras: Record<string, string>): string {
  const entries = Object.entries(extras);
  const isProfile = (v: string) => /linkedin\.com\/(in|pub)\//i.test(v);
  const isCompany = (v: string) => /linkedin\.com\/company\//i.test(v);
  for (const [k, v] of entries) { if (/linkedin/i.test(k) && !/company/i.test(k)) { const s = normLi(v); if (isProfile(s)) return s; } }
  for (const [, v] of entries) { const s = normLi(v); if (isProfile(s)) return s; }
  for (const [k, v] of entries) { if (/linkedin/i.test(k) && !/company/i.test(k)) { const s = normLi(v); if (s && !isCompany(s)) return s; } }
  return "";
}
export function fieldOf(extras: Record<string, string>, re: RegExp): string {
  const keyed = Object.entries(extras).find(([k, v]) => re.test(k) && String(v || "").trim());
  return keyed ? String(keyed[1]).trim() : "";
}
export function nameParts(full: string, extras: Record<string, string>): { firstName: string; lastName: string } {
  const first = fieldOf(extras, /^(first.?name|f.?name|given.?name)$/i) || fieldOf(extras, /first.?name/i);
  const last = fieldOf(extras, /^(last.?name|l.?name|surname|family.?name)$/i) || fieldOf(extras, /last.?name|surname/i);
  if (first || last) return { firstName: first, lastName: last };
  const parts = String(full || "").trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}
export function leadLocationOf(extras: Record<string, string>): string {
  const loc = fieldOf(extras, /^(location|person.?location|lead.?location|geo)$/i);
  if (loc) return loc;
  const city = fieldOf(extras, /^(city|person.?city|lead.?city)$/i);
  const country = fieldOf(extras, /^(country|person.?country|lead.?country)$/i);
  return [city, country].filter(Boolean).join(", ");
}

export function pageArgs(sp: URLSearchParams): { page: number; limit: number } {
  const limit = Math.max(1, Math.min(100, Number(sp.get("limit")) || 10));
  const page = Math.max(1, Number(sp.get("page")) || 1);
  return { page, limit };
}

export async function resolveRefs(me: SdrIdentity, refs: unknown): Promise<WlItem[]> {
  const parsed = (Array.isArray(refs) ? refs : []).map((r) => parseRef(String(r))).filter((r): r is { projectId: string; acctKey: string } => !!r && me.projectIds.includes(r.projectId));
  if (parsed.length === 0) return [];
  const byProject = new Map<string, string[]>();
  for (const r of parsed) byProject.set(r.projectId, [...(byProject.get(r.projectId) || []), r.acctKey]);
  const found = await Promise.all(Array.from(byProject.entries()).map(async ([projectId, keys]) => {
    const docs = await ProjectAccount.find({ projectId, $or: [{ acctKey: { $in: keys } }, { domain: { $in: keys } }] }).select("acctKey domain").lean<Array<{ acctKey?: string; domain: string }>>();
    return docs.map((d) => ({ projectId, acctKey: d.acctKey || d.domain, addedAt: new Date() }));
  }));
  const seen = new Set<string>();
  return found.flat().filter((i) => { const k = `${i.projectId}|${i.acctKey}`; if (seen.has(k)) return false; seen.add(k); return true; });
}


export async function loadAccounts(items: WlItem[]): Promise<Map<string, PaDoc>> {
  const byProject = new Map<string, string[]>();
  for (const i of items) byProject.set(i.projectId, [...(byProject.get(i.projectId) || []), i.acctKey]);
  const out = new Map<string, PaDoc>();
  await Promise.all(Array.from(byProject.entries()).map(async ([projectId, keys]) => {
    const docs = await ProjectAccount.find({ projectId, $or: [{ acctKey: { $in: keys } }, { domain: { $in: keys } }] }).select(PA_FIELDS).lean<PaDoc[]>();
    for (const d of docs) {
      out.set(refOf(projectId, d.acctKey || d.domain), d);
      if (d.domain && d.domain !== d.acctKey) out.set(refOf(projectId, d.domain), d);
    }
  }));
  return out;
}

export function mergeItems(w: WlDoc, me: SdrIdentity, mine: WlItem[]): WlItem[] {
  if (!isSdrList(w)) return mine.filter((i) => i.projectId === w.projectId);
  const foreign = (w.items || []).filter((i) => !me.projectIds.includes(i.projectId));
  return [...foreign, ...mine];
}

export function itemsUpdate(w: WlDoc, items: WlItem[]): Record<string, unknown> {
  if (!isSdrList(w)) return { acctKeys: Array.from(new Set(items.filter((i) => i.projectId === w.projectId).map((i) => i.acctKey))) };
  return { items };
}
