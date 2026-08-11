import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { canWriteFor, canReadClient } from "@/lib/admin-tabs";

export type TemplatesAccess = { ok: boolean; role: string; canWrite: boolean };

const STAFF = new Set(["superadmin", "admin", "pod"]);

export async function authorizeTemplatesAccess(email: string, projectId: string): Promise<TemplatesAccess> {
  const e = (email || "").toLowerCase().trim();
  const pid = (projectId || "").trim();
  if (!e || !pid) return { ok: false, role: "", canWrite: false };
  if (e === SUPERADMIN_EMAIL) return { ok: true, role: "superadmin", canWrite: true };

  await connectDB();
  const u = await UserModel.findOne({ email: e })
    .select("role projectId clientAccess")
    .lean<{ role?: string; projectId?: string; clientAccess?: Record<string, string> }>();
  const role = u?.role || "";

  if (STAFF.has(role)) return { ok: true, role, canWrite: true };

  if (role === "client") {
    const ca = u?.clientAccess || null;
    const owns = (!!u?.projectId && u.projectId === pid) || (ca != null && Object.prototype.hasOwnProperty.call(ca, pid));
    if (!owns || !canReadClient(ca, pid)) return { ok: false, role, canWrite: false };
    return { ok: true, role, canWrite: canWriteFor("client", ca, pid) };
  }

  return { ok: false, role, canWrite: false };
}
