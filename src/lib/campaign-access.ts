import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ClientCampaign from "@/lib/models/client-campaign";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { canWriteFor } from "@/lib/admin-tabs";

export async function canActorWriteCampaign(actor: string, campaignId: string | number): Promise<boolean> {
  const e = (actor || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role clientAccess").lean<{ role?: string; clientAccess?: Record<string, string> }>();
  if (!u) return false;
  const role = u.role || "";
  if (role === "superadmin" || role === "admin" || role === "pod") return true;

  const cid = Number(campaignId);
  let projectId = "";
  const snap = await CampaignSnapshot.findOne({ smartleadCampaignId: cid }).select("projectId").lean<{ projectId?: string }>();
  projectId = snap?.projectId || "";
  if (!projectId) {
    const cc = await ClientCampaign.findOne({ smartleadCampaignId: cid }).select("projectId").lean<{ projectId?: string }>();
    projectId = cc?.projectId || "";
  }
  if (!projectId) return false;
  return canWriteFor(role, u.clientAccess, projectId);
}
