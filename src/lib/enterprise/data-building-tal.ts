import * as XLSX from "xlsx";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import TalAccount from "@/lib/models/tal-account";
import { csvOf, loadLeadBook, type SdrLeadRow } from "@/lib/enterprise/sdr-book";
import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { keyOf, outreachOf, type TalDoc, type UniverseEntry } from "@/lib/enterprise/data-building";
import { nameParts } from "@/lib/enterprise/person-name";

export type TalOwner = { email: string; name: string };

export type TalRow = {
  projectId: string; domain: string; name: string; workspace: string; linkedin?: string;
  profileId: string; profileName: string; score: number; confidence: string; status: string; priority: string; reason?: string;
  ownerEmail: string; ownerName: string; territory: string;
  stakeholders: number; contactable: number; people: string[]; signals: number;
  outreach: string; lastActivity: string | null; lastActivityText: string; addedAt: string | null;
  industry: string; category: string; location: string; country: string; hq: string; employees: string; revenue: string;
  tech: string[]; funding: string; missing: string[];
};

export type TalFilters = Record<string, string>;

export type TalContext = {
  rows: TalRow[];
  leadsByKey: Map<string, SdrLeadRow[]>;
  owners: TalOwner[];
};

const iso = (d: Date | string | null | undefined) => {
  if (!d) return null;
  const t = new Date(d);
  return Number.isFinite(t.getTime()) ? t.toISOString() : null;
};

export async function companyOwners(me: SdrIdentity): Promise<{ owners: TalOwner[]; byProject: Map<string, TalOwner> }> {
  const [users, projects] = await Promise.all([
    UserModel.find({ companyId: me.companyId, accountType: "enterprise", entRole: "sdr" }).select("email name").lean<Array<{ email: string; name?: string }>>(),
    Project.find({ id: { $in: me.projectIds } }).select("id sdrEmail").lean<Array<{ id: string; sdrEmail?: string }>>(),
  ]);
  const owners = users.map((u) => ({ email: u.email.toLowerCase(), name: u.name || u.email })).sort((a, b) => a.name.localeCompare(b.name));
  const byEmail = new Map(owners.map((o) => [o.email, o]));
  const byProject = new Map<string, TalOwner>();
  for (const p of projects) {
    const e = String(p.sdrEmail || "").toLowerCase();
    if (e && byEmail.has(e)) byProject.set(p.id, byEmail.get(e)!);
  }
  return { owners, byProject };
}

export function fitReasonOf(u: UniverseEntry, r: TalDoc | undefined): string {
  if (u.extra.aiReason) return u.extra.aiReason;
  const outs = r?.outcomes || [];
  if (!outs.length) return "";
  const list = (res: string) => outs.filter((o) => o.result === res).map((o) => o.detail || o.label).filter(Boolean);
  const pass = list("pass"), fail = list("fail"), missing = list("missing");
  return [pass.length ? `Matches: ${pass.join("; ")}.` : "", fail.length ? `Doesn't match: ${fail.join("; ")}.` : "", missing.length ? `No data for: ${missing.join("; ")}.` : ""].filter(Boolean).join(" ");
}

export function talRowOf(
  u: UniverseEntry,
  r: TalDoc & { ownerEmail?: string; ownerName?: string; ownerCleared?: boolean },
  people: SdrLeadRow[],
  byProject: Map<string, TalOwner>,
  profileName: Map<string, string>,
): TalRow {
  const owner = r.ownerEmail ? { email: r.ownerEmail, name: r.ownerName || r.ownerEmail } : r.ownerCleared ? null : byProject.get(r.projectId) || null;
  return {
    projectId: u.row.projectId, domain: u.row.domain, name: u.row.name, workspace: u.row.clientName, linkedin: u.extra.linkedin || "",
    profileId: r.profileId || "", profileName: r.profileId ? profileName.get(r.profileId) || "Deleted profile" : "",
    score: r.score || 0, confidence: r.confidence || "", status: r.status || "", priority: r.priority || "medium", reason: fitReasonOf(u, r),
    ownerEmail: owner?.email || "", ownerName: owner?.name || "", territory: u.territory,
    stakeholders: people.length, contactable: people.filter((p) => p.email || p.phone).length, people: people.slice(0, 3).map((p) => p.name),
    signals: u.signals, outreach: outreachOf(u.row.stage),
    lastActivity: u.row.activity.at || iso(r.updatedAt), lastActivityText: u.row.activity.text || "",
    addedAt: iso(r.addedToTalAt),
    industry: u.row.industry, category: u.category, location: u.row.location, country: u.row.country, hq: u.hq,
    employees: u.row.employees, revenue: u.row.revenue, tech: u.row.tech, funding: u.funding, missing: r.missing || [],
  };
}

export async function buildTal(me: SdrIdentity, universe: Map<string, UniverseEntry>, profileName: Map<string, string>, fresh = false, stale = false): Promise<TalContext> {
  const [recs, book, own] = await Promise.all([
    TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, state: "active" }).select("-outcomes").lean<Array<TalDoc & { ownerEmail?: string; ownerName?: string; stakeholdersFollow?: boolean; ownerCleared?: boolean }>>(),
    loadLeadBook(me, fresh, stale),
    companyOwners(me),
  ]);
  const leadsByKey = new Map<string, SdrLeadRow[]>();
  for (const l of book.rows) {
    const k = keyOf(l.projectId, l.accountDomain);
    const list = leadsByKey.get(k);
    if (list) list.push(l); else leadsByKey.set(k, [l]);
  }
  const rows: TalRow[] = [];
  for (const r of recs) {
    const k = keyOf(r.projectId, r.domain);
    const u = universe.get(k);
    if (!u) continue;
    rows.push(talRowOf(u, r, leadsByKey.get(k) || [], own.byProject, profileName));
  }
  return { rows, leadsByKey, owners: own.owners };
}

const list = (v: string | undefined) => String(v || "").split("|").map((x) => x.trim()).filter(Boolean);
const num = (v: string | undefined) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

function amount(raw: string): number | null {
  const s = String(raw || "").toLowerCase().replace(/,/g, "");
  const m = s.match(/(\d+(?:\.\d+)?)\s*(k|m|mn|b|bn|cr)?/);
  if (!m) return null;
  let n = Number(m[1]);
  if (m[2] === "k") n *= 1e3;
  else if (m[2] === "m" || m[2] === "mn") n *= 1e6;
  else if (m[2] === "b" || m[2] === "bn") n *= 1e9;
  else if (m[2] === "cr") n *= 1e7 * 0.012;
  return Number.isFinite(n) ? n : null;
}

export function filterTal(rows: TalRow[], f: TalFilters): TalRow[] {
  const q = (f.q || "").toLowerCase().trim();
  const industries = list(f.industry);
  const categories = list(f.category);
  const countries = list(f.location);
  const techs = list(f.tech).map((t) => t.toLowerCase());
  const fundings = list(f.funding);
  const outreach = list(f.outreach);
  const territories = list(f.territory);
  const priorities = list(f.priority);
  const owners = list(f.owner);
  const profiles = list(f.profile);
  const confidence = list(f.confidence);
  const hq = (f.hq || "").toLowerCase().trim();
  const fitMin = num(f.fitMin), fitMax = num(f.fitMax);
  const sizeMin = num(f.sizeMin), sizeMax = num(f.sizeMax);
  const revMin = num(f.revMin), revMax = num(f.revMax);
  const sigMin = num(f.signalsMin), stakeMin = num(f.stakeMin), contactMin = num(f.contactableMin);
  const actDays = num(f.activityDays), addDays = num(f.addedDays);
  const now = Date.now();
  return rows.filter((r) => {
    if (q && ![r.name, r.domain, r.industry, r.location, r.ownerName, r.territory, ...r.tech].some((v) => v.toLowerCase().includes(q))) return false;
    if (industries.length && !industries.includes(r.industry)) return false;
    if (categories.length && !categories.includes(r.category)) return false;
    if (countries.length && !countries.includes(r.country)) return false;
    if (hq && !r.hq.toLowerCase().includes(hq)) return false;
    if (techs.length && !techs.some((t) => r.tech.some((x) => x.toLowerCase() === t))) return false;
    if (fundings.length && !fundings.includes(r.funding)) return false;
    if (territories.length && !territories.includes(r.territory)) return false;
    if (priorities.length && !priorities.includes(r.priority)) return false;
    if (owners.length && !owners.some((o) => (o === "unassigned" ? !r.ownerEmail : r.ownerEmail === o))) return false;
    if (profiles.length && !profiles.includes(r.profileId)) return false;
    if (confidence.length && !confidence.includes(r.confidence)) return false;
    if (outreach.length && !outreach.includes(r.outreach)) return false;
    if (fitMin != null && r.score < fitMin) return false;
    if (fitMax != null && r.score > fitMax) return false;
    if (sizeMin != null || sizeMax != null) {
      const n = amount(r.employees);
      if (n == null || (sizeMin != null && n < sizeMin) || (sizeMax != null && n > sizeMax)) return false;
    }
    if (revMin != null || revMax != null) {
      const n = amount(r.revenue);
      if (n == null || (revMin != null && n < revMin) || (revMax != null && n > revMax)) return false;
    }
    if (sigMin != null && r.signals < sigMin) return false;
    if (stakeMin != null && r.stakeholders < stakeMin) return false;
    if (contactMin != null && r.contactable < contactMin) return false;
    if (actDays != null && (!r.lastActivity || now - new Date(r.lastActivity).getTime() > actDays * 86_400_000)) return false;
    if (addDays != null && (!r.addedAt || now - new Date(r.addedAt).getTime() > addDays * 86_400_000)) return false;
    if (f.card === "unassigned" && r.ownerEmail) return false;
    if (f.card === "nostake" && r.stakeholders > 0) return false;
    if (f.card === "high" && r.priority !== "high") return false;
    if (f.card === "outreach" && r.outreach !== "Active" && r.outreach !== "Meeting Booked") return false;
    if (f.card === "review" && r.status === "relevant" && r.missing.length === 0) return false;
    return true;
  });
}

export function sortTal(rows: TalRow[], sort: string): TalRow[] {
  const dir = sort.startsWith("-") ? -1 : 1;
  const key = sort.replace(/^-/, "");
  const prio: Record<string, number> = { high: 3, medium: 2, low: 1 };
  return [...rows].sort((a, b) => {
    let d = 0;
    if (key === "name") d = a.name.localeCompare(b.name);
    else if (key === "priority") d = (prio[a.priority] || 0) - (prio[b.priority] || 0);
    else if (key === "owner") d = (a.ownerName || "~").localeCompare(b.ownerName || "~");
    else if (key === "stakeholders") d = a.stakeholders - b.stakeholders;
    else if (key === "contactable") d = a.contactable - b.contactable;
    else if (key === "signals") d = a.signals - b.signals;
    else if (key === "activity") d = String(a.lastActivity || "").localeCompare(String(b.lastActivity || ""));
    else d = a.score - b.score;
    return dir * d || a.name.localeCompare(b.name);
  });
}

export function talKpis(rows: TalRow[]) {
  return {
    all: rows.length,
    unassigned: rows.filter((r) => !r.ownerEmail).length,
    noStakeholders: rows.filter((r) => r.stakeholders === 0).length,
    high: rows.filter((r) => r.priority === "high").length,
    outreach: rows.filter((r) => r.outreach === "Active" || r.outreach === "Meeting Booked").length,
    review: rows.filter((r) => r.status !== "relevant" || r.missing.length > 0).length,
  };
}

export function talOptions(rows: TalRow[]) {
  const count = (vals: string[]) => {
    const m = new Map<string, number>();
    for (const v of vals) if (v) m.set(v, (m.get(v) || 0) + 1);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([value, c]) => ({ value, count: c }));
  };
  return {
    industries: count(rows.map((r) => r.industry)),
    categories: count(rows.map((r) => r.category)),
    countries: count(rows.map((r) => r.country)),
    tech: count(rows.flatMap((r) => r.tech)).slice(0, 80),
    funding: count(rows.map((r) => r.funding)),
    territories: count(rows.map((r) => r.territory)),
  };
}

export type ExportSpec = {
  include: { account?: boolean; icp?: boolean; scores?: boolean; signals?: boolean; owner?: boolean; fields?: boolean; stakeholders?: boolean; emails?: boolean; phones?: boolean; engagement?: boolean };
  format: "csv" | "xlsx";
};

export function exportTal(rows: TalRow[], leadsByKey: Map<string, SdrLeadRow[]>, spec: ExportSpec, raw: Map<string, Record<string, unknown>>): { body: Buffer | string; type: string; name: string } {
  const inc = spec.include;
  const head: string[] = [];
  const acct = (r: TalRow): Array<string | number> => {
    const out: Array<string | number> = [];
    if (inc.account !== false) out.push(r.name, r.domain, r.industry, r.category, r.hq, r.country, r.employees, r.revenue, r.tech.join("; "));
    if (inc.icp) out.push(r.profileName, r.status, r.missing.join("; "));
    if (inc.scores) out.push(r.score, r.confidence, r.priority);
    if (inc.signals) out.push(r.signals);
    if (inc.owner) out.push(r.ownerName, r.territory, r.workspace);
    if (inc.engagement) out.push(r.outreach, r.lastActivity || "", r.lastActivityText);
    return out;
  };
  if (inc.account !== false) head.push("Company", "Domain", "Industry", "Category", "Headquarters", "Country", "Employees", "Revenue", "Technologies");
  if (inc.icp) head.push("Target Profile", "Fit Status", "Missing Info");
  if (inc.scores) head.push("Fit Score", "Confidence", "Priority");
  if (inc.signals) head.push("Signals");
  if (inc.owner) head.push("Owner", "Territory", "Workspace");
  if (inc.engagement) head.push("Outreach", "Last Activity", "Last Activity Detail");
  const fieldKeys: string[] = [];
  if (inc.fields) {
    const seen = new Set<string>();
    for (const r of rows) for (const k of Object.keys(raw.get(keyOf(r.projectId, r.domain)) || {})) if (!seen.has(k) && !/^score(reason|confidence|dat)/i.test(k)) { seen.add(k); fieldKeys.push(k); }
    head.push(...fieldKeys);
  }
  const fields = (r: TalRow) => fieldKeys.map((k) => String((raw.get(keyOf(r.projectId, r.domain)) || {})[k] ?? ""));
  const withPeople = !!(inc.stakeholders || inc.emails || inc.phones);
  if (withPeople) {
    if (inc.stakeholders) head.push("Full Name", "First Name", "Last Name", "Title", "LinkedIn", "Status");
    if (inc.emails) head.push("Email");
    if (inc.phones) head.push("Phone");
  } else {
    head.push("Stakeholders", "Contactable");
  }
  const body: Array<Array<string | number>> = [];
  for (const r of rows) {
    const base = [...acct(r), ...fields(r)];
    if (!withPeople) { body.push([...base, r.stakeholders, r.contactable]); continue; }
    const people = leadsByKey.get(keyOf(r.projectId, r.domain)) || [];
    if (people.length === 0) { body.push([...base, ...new Array(head.length - base.length).fill("")]); continue; }
    for (const p of people) {
      const extra: Array<string | number> = [];
      if (inc.stakeholders) { const n = nameParts(p.name); extra.push(n.full, n.first, n.last, p.title, p.linkedin, p.status); }
      if (inc.emails) extra.push(p.email);
      if (inc.phones) extra.push(p.phone);
      body.push([...base, ...extra]);
    }
  }
  if (spec.format === "xlsx") {
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Target List");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return { body: buf, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name: "active-tal.xlsx" };
  }
  return { body: csvOf(head, body), type: "text/csv; charset=utf-8", name: "active-tal.csv" };
}
