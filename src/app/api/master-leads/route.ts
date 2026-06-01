import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import SmartleadCache from "@/lib/models/smartlead-cache";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { resolveAllClientCampaignIds } from "@/lib/templates-sync";
import { fetchAllCampaigns, fetchCampaignLeads, mapLimited } from "@/lib/smartlead";
import { runOnce, isRunning } from "@/lib/background-sync";
import { isDemoProject } from "@/lib/demo-data";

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

interface StoredLead {
  email: string;
  firstName: string;
  lastName: string;
  companyName: string;
  jobTitle: string;
  phone: string;
  status: string;
  campaignIds: number[];
  createdAt: string;
}

interface MasterLeadsCache {
  leads: StoredLead[];
  campaigns: { id: number; name: string }[];
  configured: boolean;
  reason?: string;
  fetchedAt: number;
}

type LeadRows = NonNullable<Awaited<ReturnType<typeof fetchCampaignLeads>>["data"]>;

const PAGE_SIZE = 100;
const MAX_PAGES_PER_CAMPAIGN = 50;
const SYNC_TTL_MS = 10 * 60_000;

const cachePath = (projectId: string) => `master-leads:${projectId}`;

async function loadCache(projectId: string): Promise<MasterLeadsCache | null> {
  await connectDB();
  const doc = await SmartleadCache.findOne({ path: cachePath(projectId) })
    .select("data")
    .lean<{ data?: MasterLeadsCache }>();
  return doc?.data ?? null;
}

async function saveCache(projectId: string, data: MasterLeadsCache): Promise<void> {
  await connectDB();
  await SmartleadCache.updateOne(
    { path: cachePath(projectId) },
    { $set: { data, fetchedAt: new Date() } },
    { upsert: true }
  );
}

async function loadSelection(projectId: string): Promise<number[]> {
  await connectDB();
  const project = await Project.findOne({ id: projectId })
    .select("masterLeadCampaignIds")
    .lean<{ masterLeadCampaignIds?: (string | number)[] }>();
  return (project?.masterLeadCampaignIds || [])
    .map((s) => Number(String(s).trim()))
    .filter((n) => Number.isFinite(n));
}

async function syncMasterLeads(projectId: string): Promise<void> {
  const linkedIds = await resolveAllClientCampaignIds(projectId);
  const all = await fetchAllCampaigns().catch(() => []);
  const nameById = new Map(all.map((c) => [c.id, c.name || `Campaign ${c.id}`]));
  const campaigns = linkedIds.map((id) => ({ id, name: nameById.get(id) || `Campaign ${id}` }));

  if (linkedIds.length === 0) {
    await saveCache(projectId, { leads: [], campaigns, configured: false, reason: "no-campaigns", fetchedAt: Date.now() });
    return;
  }

  const byEmail = new Map<string, StoredLead>();
  const ingest = (rows: LeadRows | undefined, cid: number) => {
    for (const r of rows || []) {
      const lead = r.lead || {};
      const email = (lead.email || "").trim().toLowerCase();
      if (!email) continue;
      const existing = byEmail.get(email);
      if (existing) {
        if (!existing.campaignIds.includes(cid)) existing.campaignIds.push(cid);
        if (!existing.firstName && lead.first_name) existing.firstName = lead.first_name;
        if (!existing.lastName && lead.last_name) existing.lastName = lead.last_name;
        if (!existing.companyName && lead.company_name) existing.companyName = lead.company_name;
        if (!existing.jobTitle && lead.job_title) existing.jobTitle = lead.job_title;
        if (!existing.phone && lead.phone_number) existing.phone = lead.phone_number;
      } else {
        byEmail.set(email, {
          email,
          firstName: lead.first_name || "",
          lastName: lead.last_name || "",
          companyName: lead.company_name || "",
          jobTitle: lead.job_title || "",
          phone: lead.phone_number || "",
          status: r.campaign_lead_map?.status || "",
          campaignIds: [cid],
          createdAt: r.campaign_lead_map?.created_at || "",
        });
      }
    }
  };

  const pageTasks: { cid: number; offset: number }[] = [];
  const sequentialCampaigns: number[] = [];

  const firstPages = await mapLimited(linkedIds, async (cid) => {
    try {
      const resp = await fetchCampaignLeads(String(cid), { limit: PAGE_SIZE, offset: 0, force: true });
      return { cid, resp };
    } catch {
      return { cid, resp: null };
    }
  });

  for (const fp of firstPages) {
    if (!fp?.resp) continue;
    ingest(fp.resp.data, fp.cid);
    const total = fp.resp.total_leads;
    if (typeof total === "number" && total > 0) {
      const cap = Math.min(total, PAGE_SIZE * MAX_PAGES_PER_CAMPAIGN);
      for (let offset = PAGE_SIZE; offset < cap; offset += PAGE_SIZE) pageTasks.push({ cid: fp.cid, offset });
    } else if ((fp.resp.data || []).length === PAGE_SIZE) {
      sequentialCampaigns.push(fp.cid);
    }
  }

  await mapLimited(pageTasks, async ({ cid, offset }) => {
    try {
      const resp = await fetchCampaignLeads(String(cid), { limit: PAGE_SIZE, offset, force: true });
      ingest(resp.data, cid);
    } catch {
      /* skip page */
    }
  });

  await mapLimited(sequentialCampaigns, async (cid) => {
    for (let page = 1; page < MAX_PAGES_PER_CAMPAIGN; page++) {
      try {
        const resp = await fetchCampaignLeads(String(cid), { limit: PAGE_SIZE, offset: page * PAGE_SIZE, force: true });
        const rows = resp.data || [];
        if (rows.length === 0) break;
        ingest(rows, cid);
        if (rows.length < PAGE_SIZE) break;
      } catch {
        break;
      }
    }
  });

  const leads = Array.from(byEmail.values()).sort(
    (a, b) => (a.companyName || "").localeCompare(b.companyName || "") || a.email.localeCompare(b.email)
  );
  await saveCache(projectId, { leads, campaigns, configured: true, fetchedAt: Date.now() });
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

  const key = cachePath(projectId);
  const cached = await loadCache(projectId);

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
