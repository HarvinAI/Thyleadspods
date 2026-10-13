import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { sdrIdentity, type SdrIdentity } from "@/lib/enterprise/sdr-scope";

export type SdrInboxScope = {
  me: SdrIdentity;
  campaignIds: number[];
  campaigns: Array<{ id: number; name: string; projectId: string }>;
};

export async function sdrInboxScope(actor: string): Promise<SdrInboxScope | null> {
  const me = await sdrIdentity(actor);
  if (!me) return null;
  await connectDB();
  const [rows, projects] = await Promise.all([
    ClientCampaign.find({ projectId: { $in: me.projectIds } })
      .select("smartleadCampaignId name projectId")
      .lean<Array<{ smartleadCampaignId?: number | null; name?: string; projectId: string }>>(),
    Project.find({ id: { $in: me.projectIds }, companyId: me.companyId })
      .select("id smartleadCampaignIds")
      .lean<Array<{ id: string; smartleadCampaignIds?: Array<string | number> }>>(),
  ]);
  const byId = new Map<number, { id: number; name: string; projectId: string }>();
  for (const r of rows) {
    const id = Number(r.smartleadCampaignId);
    if (Number.isFinite(id) && id > 0) byId.set(id, { id, name: r.name || `Campaign ${id}`, projectId: r.projectId });
  }
  for (const p of projects) {
    for (const raw of p.smartleadCampaignIds || []) {
      const id = Number(raw);
      if (Number.isFinite(id) && id > 0 && !byId.has(id)) byId.set(id, { id, name: `Campaign ${id}`, projectId: p.id });
    }
  }
  return { me, campaignIds: Array.from(byId.keys()), campaigns: Array.from(byId.values()) };
}

export function campaignClause(scope: SdrInboxScope): Record<string, unknown> {
  return { campaignId: scope.campaignIds.length ? { $in: scope.campaignIds } : -1 };
}

export async function companyMembers(companyId: string): Promise<Array<{ name: string; email: string; role: string }>> {
  await connectDB();
  const rows = await UserModel.find({ companyId, accountType: "enterprise" })
    .select("name email entRole")
    .lean<Array<{ name?: string; email: string; entRole?: string }>>();
  return rows
    .filter((r) => r.entRole === "sdr" || r.entRole === "ent_admin")
    .map((r) => ({ name: r.name || r.email, email: r.email, role: r.entRole === "ent_admin" ? "SDR Head" : "SDR" }));
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);
}
