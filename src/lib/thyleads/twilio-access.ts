import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export type TwilioActor = { email: string; name: string; admin: boolean };

export async function twilioActor(raw: string): Promise<TwilioActor | null> {
  const email = String(raw || "").toLowerCase().trim();
  if (!email) return null;
  if (!(await actorTabAccess(email, "twilio"))) return null;
  await connectDB();
  const u = await UserModel.findOne({ email }).select("name role accountType").lean<{ name?: string; role?: string; accountType?: string } | null>();
  if (!u && email !== SUPERADMIN_EMAIL) return null;
  if (u?.accountType === "enterprise") return null;
  const admin = email === SUPERADMIN_EMAIL || u?.role === "superadmin" || u?.role === "admin";
  return { email, name: u?.name || email.split("@")[0], admin };
}
