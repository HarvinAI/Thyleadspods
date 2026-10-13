import UserModel from "@/lib/models/user";
import { tabsForEnterpriseRole, asEnterpriseRole } from "@/lib/enterprise/enterprise";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { hasTabAccess } from "@/lib/admin-tabs";

export async function actorTabAccess(email: string, tabKey: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  const u = await UserModel.findOne({ email: e }).select("role accessTabs accountType entRole")
    .lean<{ role?: string; accessTabs?: string[]; accountType?: string; entRole?: string }>();
  if (!u) return false;
  const accessTabs = u.accountType === "enterprise"
    ? tabsForEnterpriseRole(asEnterpriseRole(u.entRole))
    : (Array.isArray(u.accessTabs) ? u.accessTabs : null);
  return hasTabAccess(u.role || "", accessTabs, tabKey);
}
