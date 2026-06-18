import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import ClientCampaign from "@/lib/models/client-campaign";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";
import { accountDemoScore } from "@/lib/account-score";

export const maxDuration = 60;

const MAX_ROWS = 5000;

const EXCLUDE_KEYS = new Set(["business_motion", "fit_score", "intent_score", "why_new_score", "reach_score", "final_score", "added_on", "technologies", "in_campaign"]);
const ALIAS_KEYS: Record<string, string> = { industry: "category", location: "geography" };
const canonicalKey = (key: string): string => ALIAS_KEYS[key] || key;

type ColumnConfig = { key: string; label: string; type: "text" | "number" | "url"; system?: boolean };
type StoredRow = { domain: string; company: string; dnc?: boolean; rootKey?: string; extras?: Record<string, string> };

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type MasterAccount = {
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

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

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
      if (EXCLUDE_KEYS.has(c.key) || ALIAS_KEYS[c.key]) continue;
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
        if (!v || EXCLUDE_KEYS.has(k)) continue;
        const target = canonicalKey(k);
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
  const accounts = all.slice(0, MAX_ROWS);
  const clientsRepresented = new Set(all.flatMap((a) => a.clients.map((c) => c.projectId))).size;
  const sharedAccounts = all.filter((a) => a.clientCount > 1).length;

  return NextResponse.json({
    accounts,
    columns,
    totals: { accounts: totalAccounts, shown: accounts.length, clientsRepresented, sharedAccounts },
    truncated: totalAccounts > accounts.length,
  });
}
