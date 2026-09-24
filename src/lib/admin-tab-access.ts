import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { hasTabAccess } from "@/lib/admin-tabs";

export async function actorTabAccess(email: string, tabKey: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  const u = await UserModel.findOne({ email: e }).select("role accessTabs").lean<{ role?: string; accessTabs?: string[] }>();
  if (!u) return false;
  const accessTabs = Array.isArray(u.accessTabs) ? u.accessTabs : null;
  return hasTabAccess(u.role || "", accessTabs, tabKey);
}
