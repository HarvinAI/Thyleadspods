import UserModel from "@/lib/models/user";
import { tabsForEnterpriseRole } from "@/lib/enterprise";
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
  const u = await UserModel.findOne({ email: e }).select("role accessTabs accountType entRole")
    .lean<{ role?: string; accessTabs?: string[]; accountType?: string; entRole?: string }>();
  if (!u) return false;
  // Same rule as the identity payload: for an enterprise account the surface comes from
  // its role, not from the grant written when it registered. Hiding a tab from the nav
  // while the endpoint behind it still answers is not hiding it.
  const accessTabs = u.accountType === "enterprise"
    ? tabsForEnterpriseRole(u.entRole === "ent_admin" ? "ent_admin" : "sdr")
    : (Array.isArray(u.accessTabs) ? u.accessTabs : null);
  return hasTabAccess(u.role || "", accessTabs, tabKey);
}
