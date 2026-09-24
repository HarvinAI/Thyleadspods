import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export type Tenant =
  | { kind: "agency"; email: string; role: string }
  | { kind: "client"; email: string; role: string; projectIds: string[] }
  | { kind: "none"; email: string; role: string };

export const MATCH_NOTHING: Record<string, unknown> = { _id: { $in: [] as unknown[] } };

export async function resolveTenant(actorEmail: string | null | undefined): Promise<Tenant> {
  const email = String(actorEmail || "").trim().toLowerCase();
  if (!email) return { kind: "none", email: "", role: "" };

  if (email === SUPERADMIN_EMAIL) return { kind: "agency", email, role: "superadmin" };

  await connectDB();
  const u = await UserModel.findOne({ email })
    .select("role projectId clientAccess status")
    .lean<{ role?: string; projectId?: string; clientAccess?: Record<string, string>; status?: string } | null>();
  if (!u) return { kind: "none", email, role: "" };
  if (u.status && u.status !== "approved") return { kind: "none", email, role: "" };

  const role = String(u.role || "");
  if (role === "superadmin" || role === "admin" || role === "pod") {
    return { kind: "agency", email, role };
  }

  if (role === "client") {
    const ids = new Set<string>();
    const own = String(u.projectId || "").trim();
    if (own) ids.add(own);
    for (const pid of Object.keys(u.clientAccess || {})) {
      const k = String(pid || "").trim();
      if (k) ids.add(k);
    }
    return { kind: "client", email, role, projectIds: [...ids] };
  }

  return { kind: "none", email, role };
}

export function projectQueryFor(t: Tenant): Record<string, unknown> {
  if (t.kind === "agency") return { ...AGENCY_PROJECTS };
  if (t.kind === "client") {
    if (t.projectIds.length === 0) return MATCH_NOTHING;
    return { id: { $in: t.projectIds } };
  }
  return MATCH_NOTHING;
}

export async function projectScopedFilter(t: Tenant, field = "projectId"): Promise<Record<string, unknown>> {
  if (t.kind === "none") return MATCH_NOTHING;
  if (t.kind === "client") {
    return t.projectIds.length === 0 ? MATCH_NOTHING : { [field]: { $in: t.projectIds } };
  }
  await connectDB();
  const rows = await Project.find(AGENCY_PROJECTS).select("id").lean<{ id?: string }[]>();
  const ids = rows.map((r) => String(r.id || "")).filter(Boolean);
  return ids.length === 0 ? MATCH_NOTHING : { [field]: { $in: ids } };
}

export async function canWriteProject(t: Tenant, projectId: string): Promise<boolean> {
  const pid = String(projectId || "").trim();
  if (!pid || t.kind === "none") return false;
  if (t.kind === "client") return t.projectIds.includes(pid);
  await connectDB();
  const p = await Project.findOne({ id: pid }).select("companyId").lean<{ companyId?: string } | null>();
  return !!p && String(p.companyId || "").trim() === "";
}
