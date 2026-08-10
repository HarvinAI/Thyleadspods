import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { hasTabAccess } from "@/lib/admin-tabs";

// Server-side authorization for an admin/master tab. Honors BOTH the role default
// AND an explicit per-user `accessTabs` grant — so if a superadmin grants a tab to
// anyone (regardless of their role), they can access it. Mirrors hasTabAccess() used
// on the client so the page and its API agree.
export async function actorTabAccess(email: string, tabKey: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  const u = await UserModel.findOne({ email: e }).select("role accessTabs").lean<{ role?: string; accessTabs?: string[] }>();
  if (!u) return false;
  const accessTabs = Array.isArray(u.accessTabs) ? u.accessTabs : null;
  return hasTabAccess(u.role || "", accessTabs, tabKey);
}
