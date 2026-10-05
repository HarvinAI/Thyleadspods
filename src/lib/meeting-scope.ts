import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { connectDB } from "@/lib/mongodb";
import { tenancyOf } from "@/lib/tenancy";

export async function companyProjectIds(companyId: string): Promise<string[]> {
  const id = String(companyId || "").trim();
  if (!id) return [];
  await connectDB();
  const rows = await Project.find({ companyId: id }).select("id").lean<{ id?: string }[]>();
  return rows.map((p) => String(p.id || "").trim()).filter(Boolean);
}

export async function companyMeetingFilter(companyId: string): Promise<Record<string, unknown>> {
  const [projects, colleagues] = await Promise.all([
    Project.find({ companyId }).select("clientName").lean<{ clientName?: string }[]>(),
    UserModel.find({ companyId }).select("email").lean<{ email?: string }[]>(),
  ]);
  const names = projects.map((p) => String(p.clientName || "").trim()).filter(Boolean);
  const emails = colleagues.map((u) => String(u.email || "").toLowerCase().trim()).filter(Boolean);
  const or: Record<string, unknown>[] = [];
  if (names.length > 0) or.push({ clientName: { $in: names } });
  if (emails.length > 0) or.push({ importedBy: { $in: emails } });
  return or.length > 0 ? { $or: or } : { clientName: { $in: [] as string[] } };
}

export async function tenantScope(actorEmail: string): Promise<Record<string, unknown>> {
  const NOTHING = { clientName: { $in: [] as string[] } };
  const me = await UserModel.findOne({ email: actorEmail })
    .select("accountType companyId entRole region")
    .lean<{ accountType?: string; companyId?: string; entRole?: string; region?: string } | null>();

  const tenancy = await tenancyOf(actorEmail);
  const companyId = tenancy.kind === "enterprise" ? String(tenancy.companyId || "").trim() : "";

  if (companyId && me?.entRole === "ae") {
    const mine = await companyMeetingFilter(companyId);
    return { $and: [mine, { assignedAe: actorEmail }] };
  }

  if (companyId) return companyMeetingFilter(companyId);

  const entProjects = await Project.find({ companyId: { $exists: true, $nin: ["", null] } })
    .select("clientName")
    .lean<{ clientName?: string }[]>();
  const entNames = Array.from(new Set(entProjects.map((p) => String(p.clientName || "").trim()).filter(Boolean)));
  return entNames.length > 0 ? { clientName: { $nin: entNames } } : {};
}

export async function detailScope(actorEmail: string): Promise<Record<string, unknown> | null> {
  const email = String(actorEmail || "").trim().toLowerCase();
  if (!email) return null;
  await connectDB();
  const me = await UserModel.findOne({ email })
    .select("accountType companyId entRole region role")
    .lean<{ accountType?: string; companyId?: string; entRole?: string; region?: string; role?: string } | null>();
  if (!me) return null;

  const tenancy = await tenancyOf(email);
  const companyId = tenancy.kind === "enterprise" ? String(tenancy.companyId || "").trim() : "";

  const entProjects = await Project.find({ companyId: { $exists: true, $nin: ["", null] } })
    .select("id companyId")
    .lean<{ id?: string; companyId?: string }[]>();

  if (companyId) {
    const mine = entProjects
      .filter((p) => String(p.companyId || "").trim() === companyId)
      .map((p) => String(p.id || "").trim())
      .filter(Boolean);
    if (mine.length === 0) return { projectId: { $in: [] as string[] } };

    if (me.entRole === "ae") return { projectId: { $in: mine }, assignedAe: email };
    return { projectId: { $in: mine } };
  }

  const entIds = entProjects.map((p) => String(p.id || "").trim()).filter(Boolean);
  return entIds.length > 0 ? { projectId: { $nin: entIds } } : {};
}

export async function canWriteProjectMeetings(actorEmail: string, projectId: string): Promise<boolean> {
  const email = String(actorEmail || "").trim().toLowerCase();
  const pid = String(projectId || "").trim();
  if (!email || !pid) return false;
  await connectDB();

  const me = await UserModel.findOne({ email }).select("accountType companyId").lean<{ accountType?: string; companyId?: string } | null>();
  if (!me) return false;

  const project = await Project.findOne({ id: pid }).select("companyId").lean<{ companyId?: string } | null>();
  if (!project) return false;
  const projectCompany = String(project.companyId || "").trim();

  const tenancy = await tenancyOf(email);
  if (tenancy.kind === "enterprise") {
    const mine = String(tenancy.companyId || "").trim();
    return !!mine && mine === projectCompany;
  }
  return projectCompany === "";
}

export async function canActOnProject(actorEmail: string, role: string, projectId: string): Promise<boolean> {
  if (role === "superadmin") return true;
  return canWriteProjectMeetings(actorEmail, projectId);
}

export async function canAssignMeetings(actorEmail: string): Promise<boolean> {
  const email = String(actorEmail || "").trim().toLowerCase();
  if (!email) return false;
  await connectDB();
  const me = await UserModel.findOne({ email }).select("accountType entRole role").lean<{ accountType?: string; entRole?: string; role?: string } | null>();
  if (!me) return false;
  if (me.accountType !== "enterprise") return me.role === "superadmin" || me.role === "admin";
  return me.entRole === "ent_admin" || me.entRole === "sdr";
}
