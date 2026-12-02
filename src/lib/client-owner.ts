import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";

export type ClientOwner = { email: string; name: string };

const TTL = 60_000;
const byProject = new Map<string, { at: number; owner: ClientOwner | null }>();
const byCampaign = new Map<string, { at: number; owner: ClientOwner | null }>();

async function resolve(email: string): Promise<ClientOwner | null> {
  const e = email.toLowerCase().trim();
  if (!e) return null;
  const u = await UserModel.findOne({ email: e }).select("name email").lean<{ name?: string; email?: string } | null>();
  return u ? { email: e, name: String(u.name || "").trim() || e.split("@")[0] } : null;
}

export async function ownerOfProject(projectId: string): Promise<ClientOwner | null> {
  const hit = byProject.get(projectId);
  if (hit && Date.now() - hit.at < TTL) return hit.owner;
  await connectDB();
  const p = await Project.findOne({ id: projectId }).select("owner").lean<{ owner?: string } | null>();
  const owner = p?.owner ? await resolve(p.owner) : null;
  byProject.set(projectId, { at: Date.now(), owner });
  return owner;
}

export async function ownerOfCampaign(campaignId: string | number): Promise<ClientOwner | null> {
  const key = String(campaignId || "").trim();
  if (!key) return null;
  const hit = byCampaign.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.owner;
  await connectDB();
  const p = await Project.findOne({ ...AGENCY_PROJECTS, archived: { $ne: true }, smartleadCampaignIds: key }).select("owner").lean<{ owner?: string } | null>();
  const owner = p?.owner ? await resolve(p.owner) : null;
  byCampaign.set(key, { at: Date.now(), owner });
  return owner;
}

export async function assignOnInsert(campaignId: string | number): Promise<Record<string, unknown>> {
  const owner = await ownerOfCampaign(campaignId).catch(() => null);
  return owner ? { $setOnInsert: { assignedTo: owner.email } } : {};
}
