import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { resolveClientCampaignIds } from "@/lib/templates-sync";
import { fetchAllCampaigns, fetchCampaignLeads, mapLimited } from "@/lib/smartlead";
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

const PAGE_SIZE = 100;
const MAX_PAGES_PER_CAMPAIGN = 50;
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; payload: unknown }>();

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

  if (!force) {
    const hit = cache.get(projectId);
    if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json(hit.payload);
  }

  const linkedIds = await resolveClientCampaignIds(projectId);

  const all = await fetchAllCampaigns().catch(() => []);
  const nameById = new Map(all.map((c) => [c.id, c.name || `Campaign ${c.id}`]));

  const savedSelection = await loadSelection(projectId);
  const linkedSet = new Set(linkedIds);
  let selectedIds = savedSelection.filter((id) => linkedSet.has(id));
  if (selectedIds.length === 0) selectedIds = linkedIds;
  const selectedSet = new Set(selectedIds);

  const availableCampaigns = linkedIds.map((id) => ({
    id,
    name: nameById.get(id) || `Campaign ${id}`,
    selected: selectedSet.has(id),
  }));

  if (linkedIds.length === 0) {
    const payload = { leads: [], campaigns: 0, total: 0, configured: false, reason: "no-campaigns", availableCampaigns };
    cache.set(projectId, { at: Date.now(), payload });
    return NextResponse.json(payload);
  }

  const byEmail = new Map<string, MasterLead>();

  await mapLimited(selectedIds, async (cid) => {
    const campaignName = nameById.get(cid) || `Campaign ${cid}`;
    for (let page = 0; page < MAX_PAGES_PER_CAMPAIGN; page++) {
      let rows;
      try {
        const resp = await fetchCampaignLeads(String(cid), { limit: PAGE_SIZE, offset: page * PAGE_SIZE, force });
        rows = resp.data || [];
      } catch {
        break;
      }
      if (rows.length === 0) break;
      for (const r of rows) {
        const lead = r.lead || {};
        const email = (lead.email || "").trim().toLowerCase();
        if (!email) continue;
        const status = r.campaign_lead_map?.status || "";
        const createdAt = r.campaign_lead_map?.created_at || "";
        const existing = byEmail.get(email);
        if (existing) {
          if (!existing.campaigns.includes(campaignName)) existing.campaigns.push(campaignName);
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
            status,
            campaigns: [campaignName],
            createdAt,
          });
        }
      }
      if (rows.length < PAGE_SIZE) break;
    }
  });

  const leads = Array.from(byEmail.values()).sort(
    (a, b) => (a.companyName || "").localeCompare(b.companyName || "") || a.email.localeCompare(b.email)
  );
  const payload = { leads, campaigns: selectedIds.length, total: leads.length, configured: true, availableCampaigns };
  cache.set(projectId, { at: Date.now(), payload });
  return NextResponse.json(payload);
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

  const linkedIds = await resolveClientCampaignIds(projectId);
  const linkedSet = new Set(linkedIds);
  const campaignIds = (Array.isArray(body.campaignIds) ? body.campaignIds : [])
    .map((s: unknown) => Number(String(s).trim()))
    .filter((n: number) => Number.isFinite(n) && linkedSet.has(n));

  await connectDB();
  await Project.updateOne({ id: projectId }, { $set: { masterLeadCampaignIds: Array.from(new Set(campaignIds)) } });
  cache.delete(projectId);

  return NextResponse.json({ ok: true, campaignIds: Array.from(new Set(campaignIds)) });
}
