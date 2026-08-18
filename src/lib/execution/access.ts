import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function canOperate(email: string): Promise<boolean> {
  const r = await actorRole(email);
  return r === "superadmin" || r === "admin" || r === "pod";
}

export async function canViewControlCenter(email: string): Promise<boolean> {
  const r = await actorRole(email);
  return r === "superadmin" || r === "admin";
}
