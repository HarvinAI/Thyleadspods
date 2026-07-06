import { connectDB } from "@/lib/mongodb";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import Project from "@/lib/models/project";
import ClientCampaign from "@/lib/models/client-campaign";
import MasterSnapshot from "@/lib/models/master-snapshot";
import { normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";
import { accountDemoScore } from "@/lib/account-score";
import { runOnce } from "@/lib/background-sync";

const MAX_ROWS = 5000;
const STALE_MS = 10 * 60_000;

type ColumnConfig = { key: string; label: string; type: "text" | "number" | "url"; system?: boolean };
type StoredRow = { domain: string; company: string; dnc?: boolean; rootKey?: string; extras?: Record<string, string> };

const ACCT_EXCLUDE = new Set(["business_motion", "fit_score", "intent_score", "why_new_score", "reach_score", "final_score", "added_on", "technologies", "in_campaign"]);
const ACCT_ALIAS: Record<string, string> = { industry: "category", location: "geography" };
const acctCanonical = (key: string): string => ACCT_ALIAS[key] || key;

export type MasterAccount = {
  rootKey: string;
  displayDomain: string;
  company: string;
  extras: Record<string, string>;
  clients: { projectId: string; clientName: string }[];
  clientCount: number;
  campaigns: string[];
  leadCount: number;
  score: number;
};

export async function buildMasterAccounts(): Promise<{ rows: MasterAccount[]; columns: ColumnConfig[]; totals: Record<string, number> }> {
  await connectDB();
  const [sheets, projects, clientCampaigns, leadsSheets] = await Promise.all([
    AccountsSheet.find({}).select("projectId rows columns").lean<Array<{ projectId: string; rows?: StoredRow[]; columns?: ColumnConfig[] }>>(),
    Project.find({}).select("id clientName").lean<Array<{ id: string; clientName?: string }>>(),
    ClientCampaign.find({ status: "active", archived: { $ne: true } }).select("projectId name").lean<Array<{ projectId: string; name: string }>>(),
    LeadsSheet.find({}).select("rows").lean<Array<{ rows?: Array<{ extras?: Record<string, string> }> }>>(),
  ]);

  const leadCountByRoot = new Map<string, number>();
  for (const ls of leadsSheets) {
    for (const lr of ls.rows || []) {
      const e = lr.extras || {};
      const site = (e.website || e.domain || e.company_website || e.url || "").trim();
      const key = rootKeyFor(normalizeDomain(site));
      if (!key) continue;
      leadCountByRoot.set(key, (leadCountByRoot.get(key) || 0) + 1);
    }
  }

  const clientNameById = new Map<string, string>();
  for (const p of projects) clientNameById.set(p.id, p.clientName || p.id);

  const campaignsByProject = new Map<string, string[]>();
  for (const c of clientCampaigns) {
    const name = (c.name || "").trim();
    if (!name) continue;
    const arr = campaignsByProject.get(c.projectId);
    if (arr) { if (!arr.includes(name)) arr.push(name); } else campaignsByProject.set(c.projectId, [name]);
  }

  const columnMap = new Map<string, ColumnConfig>();
  for (const sheet of sheets) {
    for (const c of sheet.columns || []) {
      if (c.system) continue;
      if (ACCT_EXCLUDE.has(c.key) || ACCT_ALIAS[c.key]) continue;
      if (!columnMap.has(c.key)) columnMap.set(c.key, { key: c.key, label: c.label, type: c.type });
    }
  }
  const columns = Array.from(columnMap.values());

  const byRoot = new Map<string, MasterAccount>();
  for (const sheet of sheets) {
    const clientName = clientNameById.get(sheet.projectId) || sheet.projectId;
    const seenInProject = new Set<string>();
    for (const r of sheet.rows || []) {
      if (r.dnc) continue;
      const domain = normalizeDomain(r.domain);
      if (!domain) continue;
      const key = r.rootKey || rootKeyFor(domain) || domain;
      let acc = byRoot.get(key);
      if (!acc) {
        acc = { rootKey: key, displayDomain: domain, company: r.company || "", extras: {}, clients: [], clientCount: 0, campaigns: [], leadCount: 0, score: 0 };
        byRoot.set(key, acc);
      }
      if (!acc.company && r.company) acc.company = r.company;
      if (domain.length < acc.displayDomain.length) acc.displayDomain = domain;
      for (const [k, v] of Object.entries(r.extras || {})) {
        if (!v || ACCT_EXCLUDE.has(k)) continue;
        const target = acctCanonical(k);
        if (!acc.extras[target]) acc.extras[target] = v;
      }
      if (!seenInProject.has(key)) {
        seenInProject.add(key);
        acc.clients.push({ projectId: sheet.projectId, clientName });
        acc.clientCount++;
      }
    }
  }

  const all = Array.from(byRoot.values());
  for (const a of all) {
    a.clients.sort((x, y) => x.clientName.localeCompare(y.clientName));
    const names: string[] = [];
    for (const c of a.clients) for (const n of campaignsByProject.get(c.projectId) || []) if (!names.includes(n)) names.push(n);
    a.campaigns = names;
    a.leadCount = leadCountByRoot.get(a.rootKey) || 0;
    a.score = accountDemoScore({ mau: a.extras.mau, category: a.extras.category, subCategory: a.extras.sub_category, leadCount: a.leadCount });
  }
  all.sort((a, b) => b.score - a.score || b.clientCount - a.clientCount || a.displayDomain.localeCompare(b.displayDomain));

  const totalAccounts = all.length;
  const rows = all.slice(0, MAX_ROWS);
  const clientsRepresented = new Set(all.flatMap((a) => a.clients.map((c) => c.projectId))).size;
  const sharedAccounts = all.filter((a) => a.clientCount > 1).length;

  return { rows, columns, totals: { accounts: totalAccounts, shown: rows.length, clientsRepresented, sharedAccounts } };
}

const LEAD_SYSTEM = new Set(["actions", "status"]);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function pick(extras: Record<string, string>, keys: string[]): string {
  for (const k of keys) { const v = (extras[k] || "").trim(); if (v) return v; }
  return "";
}

export type MasterLead = {
  email: string;
  name: string;
  company: string;
  extras: Record<string, string>;
  clients: { projectId: string; clientName: string }[];
  clientCount: number;
};

export async function buildMasterLeads(): Promise<{ rows: MasterLead[]; columns: ColumnConfig[]; totals: Record<string, number> }> {
  await connectDB();
  const [sheets, projects] = await Promise.all([
    LeadsSheet.find({}).select("projectId rows columns").lean<Array<{ projectId: string; rows?: Array<{ extras?: Record<string, string> }>; columns?: ColumnConfig[] }>>(),
    Project.find({}).select("id clientName").lean<Array<{ id: string; clientName?: string }>>(),
  ]);

  const clientNameById = new Map<string, string>();
  for (const p of projects) clientNameById.set(p.id, p.clientName || p.id);

  const columnMap = new Map<string, ColumnConfig>();
  for (const sheet of sheets) {
    for (const c of sheet.columns || []) {
      if (c.system || LEAD_SYSTEM.has(c.key)) continue;
      if (!columnMap.has(c.key)) columnMap.set(c.key, { key: c.key, label: c.label, type: c.type });
    }
  }
  const columns = Array.from(columnMap.values());

  const byKey = new Map<string, MasterLead>();
  let idx = 0;
  for (const sheet of sheets) {
    const clientName = clientNameById.get(sheet.projectId) || sheet.projectId;
    const seenInProject = new Set<string>();
    for (const r of sheet.rows || []) {
      const extras = r.extras || {};
      let email = pick(extras, ["email", "email_address", "work_email"]).toLowerCase();
      if (!email) {
        for (const v of Object.values(extras)) { const s = (v || "").trim().toLowerCase(); if (EMAIL_RE.test(s)) { email = s; break; } }
      }
      const name = pick(extras, ["name", "full_name", "contact_name"]) || [pick(extras, ["first_name", "firstname"]), pick(extras, ["last_name", "lastname"])].filter(Boolean).join(" ");
      const company = pick(extras, ["company", "company_name", "organization", "account"]);
      const key = email || `row:${sheet.projectId}:${idx++}`;
      let lead = byKey.get(key);
      if (!lead) {
        lead = { email, name, company, extras: {}, clients: [], clientCount: 0 };
        byKey.set(key, lead);
      }
      if (!lead.name && name) lead.name = name;
      if (!lead.company && company) lead.company = company;
      for (const [k, v] of Object.entries(extras)) { if (v && !lead.extras[k]) lead.extras[k] = v; }
      const pk = `${key}|${sheet.projectId}`;
      if (!seenInProject.has(pk)) {
        seenInProject.add(pk);
        if (!lead.clients.some((c) => c.projectId === sheet.projectId)) {
          lead.clients.push({ projectId: sheet.projectId, clientName });
          lead.clientCount++;
        }
      }
    }
  }

  const all = Array.from(byKey.values());
  all.sort((a, b) => b.clientCount - a.clientCount || (a.company || "").localeCompare(b.company || ""));
  const total = all.length;
  const rows = all.slice(0, MAX_ROWS);
  const clientsRepresented = new Set(all.flatMap((a) => a.clients.map((c) => c.projectId))).size;
  return { rows, columns, totals: { leads: total, shown: rows.length, clientsRepresented } };
}

export async function rebuildMasterSnapshot(kind: "accounts" | "leads", actor = ""): Promise<void> {
  const built = kind === "accounts" ? await buildMasterAccounts() : await buildMasterLeads();
  await MasterSnapshot.updateOne(
    { kind },
    { $set: { kind, rows: built.rows, columns: built.columns, totals: built.totals, builtAt: new Date(), builtBy: actor, cleared: false, clearedAt: null } },
    { upsert: true },
  );
}

type SnapshotDoc = { rows?: unknown[]; columns?: unknown[]; totals?: Record<string, number>; builtAt?: Date | null; cleared?: boolean };

export async function getMasterSnapshot(kind: "accounts" | "leads", opts: { force?: boolean; actor?: string } = {}): Promise<{ rows: unknown[]; columns: unknown[]; totals: Record<string, number>; builtAt: Date | null; cleared: boolean; building: boolean }> {
  await connectDB();
  const syncKey = `master-snapshot:${kind}`;
  if (opts.force) {
    await rebuildMasterSnapshot(kind, opts.actor);
  }
  let doc = await MasterSnapshot.findOne({ kind }).lean<SnapshotDoc>();
  let building = false;

  if (doc?.cleared && !opts.force) {
    return { rows: [], columns: doc.columns || [], totals: {}, builtAt: null, cleared: true, building: false };
  }

  if (!doc) {
    await rebuildMasterSnapshot(kind, opts.actor);
    doc = await MasterSnapshot.findOne({ kind }).lean<SnapshotDoc>();
  } else {
    const age = doc.builtAt ? Date.now() - new Date(doc.builtAt).getTime() : Infinity;
    if (age > STALE_MS) {
      building = true;
      runOnce(syncKey, STALE_MS, () => rebuildMasterSnapshot(kind, opts.actor));
    }
  }

  return {
    rows: doc?.rows || [],
    columns: doc?.columns || [],
    totals: doc?.totals || {},
    builtAt: doc?.builtAt || null,
    cleared: false,
    building,
  };
}

export async function clearMasterSnapshot(actor = ""): Promise<void> {
  await connectDB();
  const now = new Date();
  for (const kind of ["accounts", "leads"] as const) {
    await MasterSnapshot.updateOne(
      { kind },
      { $set: { kind, rows: [], totals: {}, cleared: true, clearedAt: now, clearedBy: actor } },
      { upsert: true },
    );
  }
}
