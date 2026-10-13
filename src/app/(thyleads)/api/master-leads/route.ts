import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { resolveAllClientCampaignIds } from "@/lib/templates-sync";
import { runOnce, isRunning } from "@/lib/background-sync";
import { loadMasterLeadsCache, syncMasterLeads, masterLeadsSyncKey } from "@/lib/thyleads/master-leads-sync";
import { isDemoProject } from "@/lib/thyleads/demo-data";

export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

interface MasterLead {
  email: string;
  firstName: string;
  lastName: string;
  companyName: string;
  jobTitle: string;
  phone: string;
  status: string;
  campaigns: string[];
  createdAt: string;
}

const SYNC_TTL_MS = 10 * 60_000;

async function loadSelection(projectId: string): Promise<number[]> {
  await connectDB();
  const project = await Project.findOne({ id: projectId })
    .select("masterLeadCampaignIds")
    .lean<{ masterLeadCampaignIds?: (string | number)[] }>();
  return (project?.masterLeadCampaignIds || [])
    .map((s) => Number(String(s).trim()))
    .filter((n) => Number.isFinite(n));
}

export async function GET(req: NextRequest) {
  const projectId = req.nextUrl.searchParams.get("projectId") || "";
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const force = req.nextUrl.searchParams.get("refresh") === "1";
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }

  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (isDemoProject(projectId)) {
    return NextResponse.json({ leads: [], campaigns: 0, total: 0, configured: false, reason: "demo" });
  }

  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({ leads: [], campaigns: 0, total: 0, configured: false, reason: "no-key" }, { status: 503 });
  }

  const key = masterLeadsSyncKey(projectId);
  const cached = await loadMasterLeadsCache(projectId);

  runOnce(key, force ? 0 : SYNC_TTL_MS, () => syncMasterLeads(projectId));
  const syncing = isRunning(key);

  if (!cached) {
    return NextResponse.json({ leads: [], campaigns: 0, total: 0, configured: true, availableCampaigns: [], syncing: true });
  }

  const pool = cached.campaigns || [];
  const poolIds = pool.map((c) => c.id);
  const poolSet = new Set(poolIds);
  const nameById = new Map(pool.map((c) => [c.id, c.name]));

  const saved = await loadSelection(projectId);
  let selectedIds = saved.filter((id) => poolSet.has(id));
  if (selectedIds.length === 0) selectedIds = poolIds;
  const selSet = new Set(selectedIds);

  const availableCampaigns = pool.map((c) => ({ id: c.id, name: c.name, selected: selSet.has(c.id) }));

  const leads: MasterLead[] = [];
  for (const l of cached.leads || []) {
    const ids = (l.campaignIds || []).filter((id) => selSet.has(id));
    if (ids.length === 0) continue;
    leads.push({
      email: l.email,
      firstName: l.firstName,
      lastName: l.lastName,
      companyName: l.companyName,
      jobTitle: l.jobTitle,
      phone: l.phone,
      status: l.status,
      createdAt: l.createdAt,
      campaigns: ids.map((id) => nameById.get(id) || `Campaign ${id}`),
    });
  }

  return NextResponse.json({
    leads,
    campaigns: selectedIds.length,
    total: leads.length,
    configured: cached.configured && poolIds.length > 0,
    reason: cached.reason,
    availableCampaigns,
    syncing,
    lastSyncedAt: cached.fetchedAt,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const projectId = String(body.projectId || "");
  const actor = String(body.actor || "");
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }

  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const linkedIds = await resolveAllClientCampaignIds(projectId);
  const linkedSet = new Set(linkedIds);
  const campaignIds = (Array.isArray(body.campaignIds) ? body.campaignIds : [])
    .map((s: unknown) => Number(String(s).trim()))
    .filter((n: number) => Number.isFinite(n) && linkedSet.has(n));

  await connectDB();
  await Project.updateOne({ id: projectId }, { $set: { masterLeadCampaignIds: Array.from(new Set(campaignIds)) } });

  return NextResponse.json({ ok: true, campaignIds: Array.from(new Set(campaignIds)) });
}
