import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import HeyreachLink from "@/lib/models/heyreach-link";
import Project from "@/lib/models/project";
import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";

export async function companyEmailCampaignIds(me: Pick<SdrIdentity, "companyId" | "projectIds">): Promise<number[]> {
  if (!me.projectIds.length || !me.companyId) return [];
  await connectDB();
  const [rows, projects] = await Promise.all([
    ClientCampaign.find({ projectId: { $in: me.projectIds } })
      .select("smartleadCampaignId")
      .lean<Array<{ smartleadCampaignId?: number | null }>>(),
    Project.find({ id: { $in: me.projectIds }, companyId: me.companyId })
      .select("smartleadCampaignIds")
      .lean<Array<{ smartleadCampaignIds?: Array<string | number> }>>(),
  ]);
  const ids = new Set<number>();
  for (const raw of [...rows.map((r) => r.smartleadCampaignId), ...projects.flatMap((p) => p.smartleadCampaignIds || [])]) {
    const id = Number(raw);
    if (Number.isFinite(id) && id > 0) ids.add(id);
  }
  return Array.from(ids);
}

export async function companyHeyreachCampaignIds(projectIds: string[]): Promise<string[]> {
  if (!projectIds.length) return [];
  await connectDB();
  const links = await HeyreachLink.find({ projectId: { $in: projectIds } })
    .select("campaignIds")
    .lean<Array<{ campaignIds?: number[] }>>();
  const ids = new Set<string>();
  for (const l of links) {
    for (const raw of l.campaignIds || []) {
      const id = Number(raw);
      if (Number.isFinite(id)) ids.add(String(id));
    }
  }
  return Array.from(ids);
}
