import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountsSheet from "@/lib/models/accounts-sheet";
import AccountLeadLink from "@/lib/models/account-lead-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";
import { normalizeDomain } from "@/lib/accounts-domain";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type LeadRow = { id: string; extras?: Record<string, string> };

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role === "superadmin";
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function pick(extras: Record<string, string>, keys: string[]): string {
  for (const k of keys) { const v = String(extras[k] || "").trim(); if (v) return v; }
  return "";
}

function emailOf(extras: Record<string, string>): string {
  for (const v of Object.values(extras || {})) {
    const s = String(v || "").trim().toLowerCase();
    if (EMAIL_RE.test(s)) return s;
  }
  return "";
}

function linkedinOf(extras: Record<string, string>): string {
  for (const v of Object.values(extras || {})) {
    const s = String(v || "").trim().toLowerCase();
    const m = /linkedin\.com\/in\/([^/?#\s]+)/.exec(s);
    if (m) return decodeURIComponent(m[1]).replace(/\/+$/, "");
  }
  return "";
}

function nameOf(extras: Record<string, string>): string {
  const n = pick(extras, ["full_name", "name"]) || `${pick(extras, ["first_name"])} ${pick(extras, ["last_name"])}`;
  return n.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function orgKeysOf(extras: Record<string, string>): string[] {
  const out: string[] = [];
  const domain = normalizeDomain(pick(extras, ["website", "domain", "company_website", "company_domain", "url", "site"]));
  if (domain) out.push(`d:${domain}`);
  const company = pick(extras, ["company", "company_name", "account", "organization", "organisation", "account_name"])
    .toLowerCase().replace(/[^a-z0-9]/g, "");
  if (company) out.push(`c:${company}`);
  return out;
}

function matchKeys(extras: Record<string, string>): string[] {
  const keys: string[] = [];
  const li = linkedinOf(extras);
  if (li) keys.push(`l:${li}`);
  const name = nameOf(extras);
  if (name) for (const o of orgKeysOf(extras)) keys.push(`n:${name}|${o}`);
  return keys;
}

export async function POST(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  await connectDB();

  let projectId = (sp.get("projectId") || "").trim();
  const client = (sp.get("client") || "").trim();
  if (!projectId && client) {
    const matches = await Project.find({ ...AGENCY_PROJECTS, clientName: { $regex: `^${client.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } })
      .select("id clientName").lean<{ id: string; clientName?: string }[]>();
    if (matches.length !== 1) return NextResponse.json({ error: `expected one client named "${client}", found ${matches.length}`, matches }, { status: 400 });
    projectId = matches[0].id;
  }
  if (!projectId) return NextResponse.json({ error: "projectId or client required" }, { status: 400 });

  const project = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string }>();
  const sheet = await LeadsSheet.findOne({ projectId }).select("rows updatedAt googleSheet googleSheets").lean<{ rows?: LeadRow[]; updatedAt?: Date | null; googleSheet?: { spreadsheetId?: string }; googleSheets?: unknown[] } | null>();
  const rows = sheet?.rows || [];
  const acc = await AccountsSheet.findOne({ projectId }).select("verifiedLeadRowIds leadStages").lean<{ verifiedLeadRowIds?: string[]; leadStages?: Record<string, string> } | null>();
  const verified = new Set((acc?.verifiedLeadRowIds || []).map(String));
  const stages: Record<string, string> = { ...(acc?.leadStages || {}) };

  const withEmail = new Map<string, LeadRow>();
  for (const r of rows) {
    const ex = r.extras || {};
    if (!emailOf(ex)) continue;
    for (const k of matchKeys(ex)) if (!withEmail.has(k)) withEmail.set(k, r);
  }

  const drop = new Map<string, LeadRow>();
  for (const r of rows) {
    const ex = r.extras || {};
    if (emailOf(ex)) continue;
    for (const k of matchKeys(ex)) {
      const keeper = withEmail.get(k);
      if (keeper) { drop.set(r.id, keeper); break; }
    }
  }

  const links = await AccountLeadLink.find({ projectId, leadRowId: { $in: Array.from(drop.keys()) } })
    .select("leadRowId campaignIds").lean<{ leadRowId: string; campaignIds?: string[] }[]>();
  const inCampaign = links.filter((l) => (l.campaignIds || []).length > 0).length;
  const droppedVerified = Array.from(drop.keys()).filter((id) => verified.has(id)).length;
  const droppedStaged = Array.from(drop.keys()).filter((id) => stages[id]).length;

  const show = (r: LeadRow) => {
    const ex = r.extras || {};
    return { id: r.id, name: nameOf(ex), email: emailOf(ex), linkedin: linkedinOf(ex), company: pick(ex, ["company", "company_name"]), domain: pick(ex, ["website", "domain", "company_website"]) };
  };
  const sample = Array.from(drop.entries()).slice(0, 15).map(([id, keeper]) => ({ remove: show(rows.find((r) => r.id === id) as LeadRow), keep: show(keeper) }));
  const summary = {
    projectId, client: project?.clientName || "",
    leadsNow: rows.length, withoutEmail: rows.filter((r) => !emailOf(r.extras || {})).length,
    toRemove: drop.size, leadsAfter: rows.length - drop.size,
    removedVerified: droppedVerified, removedStaged: droppedStaged, removedInCampaign: inCampaign,
    sheetLinked: !!(sheet?.googleSheet?.spreadsheetId || (sheet?.googleSheets || []).length),
  };

  if (sp.get("apply") !== "1") return NextResponse.json({ ok: true, apply: false, ...summary, sample });
  if (drop.size === 0) return NextResponse.json({ ok: true, apply: true, ...summary, removed: 0 });

  for (const [id, keeper] of drop) {
    if (verified.has(id)) verified.add(keeper.id);
    if (stages[id] && !stages[keeper.id]) stages[keeper.id] = stages[id];
  }

  const idMap = new Map<string, string>();
  const next: LeadRow[] = [];
  for (const r of rows) {
    if (drop.has(r.id)) continue;
    const nid = `r${next.length + 1}`;
    idMap.set(r.id, nid);
    next.push({ id: nid, extras: r.extras || {}, importedAt: (r as { importedAt?: Date | null }).importedAt || null } as LeadRow);
  }
  const nextVerified = Array.from(verified).map((id) => idMap.get(id)).filter((x): x is string => !!x);
  const nextStages: Record<string, string> = {};
  for (const [id, st] of Object.entries(stages)) { const nid = idMap.get(id); if (nid) nextStages[nid] = st; }

  const res = await LeadsSheet.updateOne(
    { projectId, updatedAt: sheet?.updatedAt ?? null },
    { $set: { rows: next, totals: { uploaded: next.length }, updatedAt: new Date() } },
  );
  if (res.modifiedCount !== 1) return NextResponse.json({ error: "leads changed while this ran — run it again" }, { status: 409 });
  await AccountsSheet.updateOne({ projectId }, { $set: { verifiedLeadRowIds: nextVerified, leadStages: nextStages } });

  const linked = await buildAccountLeadLinks(projectId);
  await rebuildProjectAccounts(projectId);

  return NextResponse.json({ ok: true, apply: true, ...summary, removed: drop.size, leadsLinked: linked.leads });
}
