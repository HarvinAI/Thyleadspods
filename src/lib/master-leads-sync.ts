import { connectDB } from "@/lib/mongodb";
import SmartleadCache from "@/lib/models/smartlead-cache";
import { resolveAllClientCampaignIds } from "@/lib/templates-sync";
import { fetchAllCampaigns, fetchCampaignLeads, mapLimited } from "@/lib/smartlead";

export interface StoredLead {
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

export interface CampaignMeta {
  id: number;
  name: string;
  status: string;
}

export interface MasterLeadsCache {
  leads: StoredLead[];
  campaigns: CampaignMeta[];
  configured: boolean;
  reason?: string;
  fetchedAt: number;
}

type LeadRows = NonNullable<Awaited<ReturnType<typeof fetchCampaignLeads>>["data"]>;

const PAGE_SIZE = 100;
const MAX_PAGES_PER_CAMPAIGN = 50;

export const masterLeadsCachePath = (projectId: string) => `master-leads:${projectId}`;
export const masterLeadsSyncKey = (projectId: string) => `master-leads:${projectId}`;

export async function loadMasterLeadsCache(projectId: string): Promise<MasterLeadsCache | null> {
  await connectDB();
  const doc = await SmartleadCache.findOne({ path: masterLeadsCachePath(projectId) })
    .select("data")
    .lean<{ data?: MasterLeadsCache }>();
  return doc?.data ?? null;
}

async function saveCache(projectId: string, data: MasterLeadsCache): Promise<void> {
  await connectDB();
  await SmartleadCache.updateOne(
    { path: masterLeadsCachePath(projectId) },
    { $set: { data, fetchedAt: new Date() } },
    { upsert: true }
  );
}

export async function syncMasterLeads(projectId: string): Promise<void> {
  const linkedIds = await resolveAllClientCampaignIds(projectId);
  const all = await fetchAllCampaigns().catch(() => []);
  const metaById = new Map(all.map((c) => [c.id, { name: c.name || `Campaign ${c.id}`, status: c.status || "" }]));
  const campaigns: CampaignMeta[] = linkedIds.map((id) => ({
    id,
    name: metaById.get(id)?.name || `Campaign ${id}`,
    status: metaById.get(id)?.status || "",
  }));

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
