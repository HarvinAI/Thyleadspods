import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { enterpriseActor } from "@/lib/enterprise/enterprise";

export type TelephonyScope = "agency" | "company";
export type TelephonyActor = { tenant: string; scope: TelephonyScope; email: string; name: string; admin: boolean; companyId: string };
export type TenantMember = { email: string; name: string; role: string };

export const asScope = (v: unknown): TelephonyScope => (v === "company" ? "company" : "agency");

export async function telephonyActor(rawEmail: string, scope: TelephonyScope): Promise<TelephonyActor | null> {
  const email = String(rawEmail || "").toLowerCase().trim();
  if (!email) return null;
  await connectDB();
  if (scope === "company") {
    const me = await enterpriseActor(email);
    if (!me?.companyId) return null;
    return { tenant: `co:${me.companyId}`, scope, email: me.email, name: me.name || me.email, admin: me.entRole === "ent_admin", companyId: me.companyId };
  }
  if (!(await actorTabAccess(email, "twilio"))) return null;
  const u = await UserModel.findOne({ email }).select("name role accountType").lean<{ name?: string; role?: string; accountType?: string } | null>();
  if (!u && email !== SUPERADMIN_EMAIL) return null;
  if (u?.accountType === "enterprise") return null;
  const admin = email === SUPERADMIN_EMAIL || u?.role === "superadmin" || u?.role === "admin";
  return { tenant: "agency", scope, email, name: u?.name || email.split("@")[0], admin, companyId: "" };
}

export async function tenantMembers(actor: TelephonyActor): Promise<TenantMember[]> {
  await connectDB();
  if (actor.scope === "company") {
    const rows = await UserModel.find({ accountType: "enterprise", companyId: actor.companyId }).select("email name entRole").lean<Array<{ email: string; name?: string; entRole?: string }>>();
    return rows.map((r) => ({ email: r.email.toLowerCase(), name: r.name || r.email, role: r.entRole === "ent_admin" ? "Head" : r.entRole === "ae" ? "AE" : "SDR" }));
  }
  const rows = await UserModel.find({ accountType: { $ne: "enterprise" }, $or: [{ role: { $in: ["superadmin", "admin"] } }, { accessTabs: "twilio" }] })
    .select("email name role").lean<Array<{ email: string; name?: string; role?: string }>>();
  return rows.map((r) => ({ email: r.email.toLowerCase(), name: r.name || r.email, role: r.role === "superadmin" ? "Super admin" : r.role === "admin" ? "Admin" : "Member" }));
}
