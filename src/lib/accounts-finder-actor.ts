import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

/**
 * Who is allowed to run the finder.
 *
 * The same check four routes need, kept in one place so a fifth route cannot quietly ship
 * with a looser one. Staff only: the finder reads a client's DNC list and account book,
 * neither of which belongs to the client's own logins.
 */
export async function actorIsStaff(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string } | null>();
  const role = u?.role || "";
  return role === "superadmin" || role === "admin" || role === "pod";
}
