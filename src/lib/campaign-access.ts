import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ClientCampaign from "@/lib/models/client-campaign";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { canWriteFor } from "@/lib/admin-tabs";

export async function canActorWriteCampaign(actor: string, campaignId: string | number): Promise<boolean> {
  const e = (actor || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role clientAccess accountType companyId")
    .lean<{ role?: string; clientAccess?: Record<string, string>; accountType?: string; companyId?: string }>();
  if (!u) return false;
  const role = u.role || "";

  const cid = Number(campaignId);
  let projectId = "";
  const snap = await CampaignSnapshot.findOne({ smartleadCampaignId: cid }).select("projectId").lean<{ projectId?: string }>();
  projectId = snap?.projectId || "";
  if (!projectId) {
    const cc = await ClientCampaign.findOne({ smartleadCampaignId: cid }).select("projectId").lean<{ projectId?: string }>();
    projectId = cc?.projectId || "";
  }

  /**
   * A company writes its own campaigns and nobody else's.
   *
   * Enterprise accounts carry role "pod" by design — signing up for a workspace must never
   * imply standing on our side — and the blanket "pod may write anything" below therefore
   * handed every company write access to every campaign the agency runs. The check has to
   * happen before that shortcut, and it is answered by the project the campaign belongs to
   * rather than by the role.
   */
  if (u.accountType === "enterprise") {
    if (!projectId) return false;
    const owner = await Project.findOne({ id: projectId }).select("companyId").lean<{ companyId?: string } | null>();
    return !!owner && (owner.companyId || "") === (u.companyId || "") && !!u.companyId;
  }

  if (role === "superadmin" || role === "admin" || role === "pod") return true;

  if (!projectId) return false;
  return canWriteFor(role, u.clientAccess, projectId);
}
