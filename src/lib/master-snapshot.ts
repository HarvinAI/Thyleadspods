import { connectDB } from "@/lib/mongodb";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import Project from "@/lib/models/project";
import ClientCampaign from "@/lib/models/client-campaign";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import MasterSnapshot from "@/lib/models/master-snapshot";
import { normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";

const MAX_ROWS = 3000;

type ColumnConfig = { key: string; label: string; type: "text" | "number" | "url"; system?: boolean };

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

export type MasterLead = {
  email: string;
  name: string;
  company: string;
  extras: Record<string, string>;
  clients: { projectId: string; clientName: string }[];
  clientCount: number;
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function pick(extras: Record<string, string>, keys: string[]): string {
  for (const k of keys) { const v = (extras[k] || "").trim(); if (v) return v; }
  return "";
}

type SnapshotDoc = { rows?: unknown[]; columns?: ColumnConfig[]; totals?: Record<string, number>; builtAt?: Date | null };

export async function getMasterSnapshot(kind: "accounts" | "leads"): Promise<{ rows: unknown[]; columns: unknown[]; totals: Record<string, number>; builtAt: Date | null; cleared: boolean; building: boolean }> {
  await connectDB();
  const doc = await MasterSnapshot.findOne({ kind }).lean<SnapshotDoc>();
  return {
    rows: doc?.rows || [],
    columns: doc?.columns || [],
    totals: doc?.totals || {},
    builtAt: doc?.builtAt || null,
    cleared: false,
    building: false,
  };
}

export async function clearMasterSnapshot(actor = ""): Promise<void> {
  await connectDB();
  const now = new Date();
  for (const kind of ["accounts", "leads"] as const) {
    await MasterSnapshot.updateOne(
      { kind },
      { $set: { kind, rows: [], columns: [], totals: {}, cleared: true, clearedAt: now, clearedBy: actor } },
      { upsert: true },
    );
  }
}

export async function pushVerifiedAccounts(projectId: string, actor = ""): Promise<{ pushed: number; total: number }> {
  await connectDB();
  const [verifiedAccts, project, campaigns, sheet, snap] = await Promise.all([
    ProjectAccount.find({ projectId, verified: true }).select("domain company rootKey extras leadCount score").lean<Array<{ domain?: string; company?: string; rootKey?: string; extras?: Record<string, string>; leadCount?: number; score?: number }>>(),
    Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string }>(),
    ClientCampaign.find({ projectId, status: "active", archived: { $ne: true } }).select("name").lean<Array<{ name?: string }>>(),
    AccountsSheet.findOne({ projectId }).select("columns").lean<{ columns?: ColumnConfig[] }>(),
    MasterSnapshot.findOne({ kind: "accounts" }).lean<{ rows?: MasterAccount[]; columns?: ColumnConfig[] }>(),
  ]);

  const clientName = project?.clientName || projectId;
  const campNames = Array.from(new Set(campaigns.map((c) => (c.name || "").trim()).filter(Boolean)));

  const byRoot = new Map<string, MasterAccount>();
  for (const r of snap?.rows || []) if (r.rootKey) byRoot.set(r.rootKey, r);

  let pushed = 0;
  for (const a of verifiedAccts) {
    const domain = normalizeDomain(a.domain || "");
    if (!domain) continue;
    const rootKey = a.rootKey || rootKeyFor(domain) || domain;
    let m = byRoot.get(rootKey);
    if (!m) { m = { rootKey, displayDomain: domain, company: a.company || "", extras: {}, clients: [], clientCount: 0, campaigns: [], leadCount: 0, score: 0 }; byRoot.set(rootKey, m); }
    if (!m.company && a.company) m.company = a.company;
    if (domain.length < m.displayDomain.length) m.displayDomain = domain;
    for (const [k, v] of Object.entries(a.extras || {})) if (v && !m.extras[k]) m.extras[k] = v;
    if (!m.clients.some((c) => c.projectId === projectId)) { m.clients.push({ projectId, clientName }); m.clientCount = m.clients.length; }
    for (const cn of campNames) if (!m.campaigns.includes(cn)) m.campaigns.push(cn);
    m.leadCount = Math.max(m.leadCount || 0, a.leadCount || 0);
    m.score = Math.max(m.score || 0, a.score || 0);
    pushed++;
  }

  const rows = Array.from(byRoot.values())
    .sort((a, b) => (b.score || 0) - (a.score || 0) || (b.clientCount - a.clientCount) || a.displayDomain.localeCompare(b.displayDomain))
    .slice(0, MAX_ROWS);

  const colMap = new Map<string, ColumnConfig>();
  for (const c of snap?.columns || []) colMap.set(c.key, c);
  for (const c of sheet?.columns || []) if (!c.system && !colMap.has(c.key)) colMap.set(c.key, { key: c.key, label: c.label, type: c.type });
  const columns = Array.from(colMap.values());

  const totals = {
    accounts: rows.length,
    shown: rows.length,
    clientsRepresented: new Set(rows.flatMap((r) => r.clients.map((c) => c.projectId))).size,
    sharedAccounts: rows.filter((r) => r.clientCount > 1).length,
  };

  await MasterSnapshot.updateOne(
    { kind: "accounts" },
    { $set: { kind: "accounts", rows, columns, totals, builtAt: new Date(), builtBy: actor, cleared: false, clearedAt: null } },
    { upsert: true },
  );
  return { pushed, total: rows.length };
}

export async function pushVerifiedLeads(projectId: string, actor = ""): Promise<{ pushed: number; total: number }> {
  await connectDB();
  const [links, leadsSheet, project, snap] = await Promise.all([
    AccountLeadLink.find({ projectId, verified: true }).select("leadRowId name").lean<Array<{ leadRowId?: string; name?: string }>>(),
    LeadsSheet.findOne({ projectId }).select("rows columns").lean<{ rows?: Array<{ id: string; extras?: Record<string, string> }>; columns?: ColumnConfig[] }>(),
    Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string }>(),
    MasterSnapshot.findOne({ kind: "leads" }).lean<{ rows?: MasterLead[]; columns?: ColumnConfig[] }>(),
  ]);

  const clientName = project?.clientName || projectId;
  const rowById = new Map<string, Record<string, string>>();
  for (const r of leadsSheet?.rows || []) rowById.set(r.id, r.extras || {});

  const byKey = new Map<string, MasterLead>();
  let seq = 0;
  for (const l of snap?.rows || []) byKey.set(l.email || `seed:${seq++}`, l);

  let pushed = 0;
  for (const link of links) {
    const extras = rowById.get(link.leadRowId || "") || {};
    if (!Object.keys(extras).length) continue;
    let email = pick(extras, ["email", "email_address", "work_email"]).toLowerCase();
    if (!email) for (const v of Object.values(extras)) { const s = (v || "").trim().toLowerCase(); if (EMAIL_RE.test(s)) { email = s; break; } }
    const name = pick(extras, ["name", "full_name", "contact_name"]) || [pick(extras, ["first_name", "firstname"]), pick(extras, ["last_name", "lastname"])].filter(Boolean).join(" ") || link.name || "";
    const company = pick(extras, ["company", "company_name", "organization", "account"]);
    const key = email || `row:${projectId}:${link.leadRowId}`;
    let m = byKey.get(key);
    if (!m) { m = { email, name, company, extras: {}, clients: [], clientCount: 0 }; byKey.set(key, m); }
    if (!m.name && name) m.name = name;
    if (!m.company && company) m.company = company;
    for (const [k, v] of Object.entries(extras)) if (v && !m.extras[k]) m.extras[k] = v;
    if (!m.clients.some((c) => c.projectId === projectId)) { m.clients.push({ projectId, clientName }); m.clientCount = m.clients.length; }
    pushed++;
  }

  const rows = Array.from(byKey.values())
    .sort((a, b) => (b.clientCount - a.clientCount) || (a.company || "").localeCompare(b.company || ""))
    .slice(0, MAX_ROWS);

  const LEAD_SYSTEM = new Set(["actions", "status"]);
  const colMap = new Map<string, ColumnConfig>();
  for (const c of snap?.columns || []) colMap.set(c.key, c);
  for (const c of leadsSheet?.columns || []) if (!c.system && !LEAD_SYSTEM.has(c.key) && !colMap.has(c.key)) colMap.set(c.key, { key: c.key, label: c.label, type: c.type });
  const columns = Array.from(colMap.values());

  const totals = {
    leads: rows.length,
    shown: rows.length,
    clientsRepresented: new Set(rows.flatMap((r) => r.clients.map((c) => c.projectId))).size,
  };

  await MasterSnapshot.updateOne(
    { kind: "leads" },
    { $set: { kind: "leads", rows, columns, totals, builtAt: new Date(), builtBy: actor, cleared: false, clearedAt: null } },
    { upsert: true },
  );
  return { pushed, total: rows.length };
}
