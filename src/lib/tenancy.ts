import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";


export type Tenancy =
  | { kind: "agency" }
  | { kind: "enterprise"; companyId: string };

export async function tenancyOf(actorEmail: string): Promise<Tenancy> {
  const e = String(actorEmail || "").trim().toLowerCase();
  if (!e) return { kind: "agency" };
  await connectDB();
  const u = await UserModel.findOne({ email: e })
    .select("role accountType companyId impersonatingCompanyId impersonatingUntil")
    .lean<{
      role?: string; accountType?: string; companyId?: string;
      impersonatingCompanyId?: string; impersonatingUntil?: Date | null;
    } | null>();
  if (!u) return { kind: "agency" };

  const isPlatformAdmin = e === SUPERADMIN_EMAIL || u.role === "superadmin" || u.role === "admin";
  const until = u.impersonatingUntil ? new Date(u.impersonatingUntil).getTime() : 0;
  if (isPlatformAdmin && u.impersonatingCompanyId && until > Date.now()) {
    return { kind: "enterprise", companyId: u.impersonatingCompanyId };
  }

  return u.accountType === "enterprise" && u.companyId
    ? { kind: "enterprise", companyId: u.companyId }
    : { kind: "agency" };
}

export type ActingAs = { companyId: string; until: string; role: "ent_admin" | "sdr" | "ae"; as: string };

export async function activeImpersonation(actorEmail: string): Promise<ActingAs | null> {
  const e = String(actorEmail || "").trim().toLowerCase();
  if (!e) return null;
  await connectDB();
  const u = await UserModel.findOne({ email: e })
    .select("impersonatingCompanyId impersonatingUntil impersonatingRole impersonatingAs")
    .lean<{ impersonatingCompanyId?: string; impersonatingUntil?: Date | null; impersonatingRole?: string; impersonatingAs?: string } | null>();
  const until = u?.impersonatingUntil ? new Date(u.impersonatingUntil).getTime() : 0;
  if (!u?.impersonatingCompanyId || until <= Date.now()) return null;
  return {
    companyId: u.impersonatingCompanyId,
    until: new Date(until).toISOString(),
    role: u.impersonatingRole === "sdr" ? "sdr" : u.impersonatingRole === "ae" ? "ae" : "ent_admin",
    as: String(u.impersonatingAs || ""),
  };
}

export function companyScope(t: Tenancy): Record<string, unknown> {
  return t.kind === "enterprise"
    ? { companyId: t.companyId }
    : { $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }] };
}

export async function scopeFor(actorEmail: string): Promise<Record<string, unknown>> {
  return companyScope(await tenancyOf(actorEmail));
}

export async function visibleProjectIds(actorEmail: string): Promise<string[]> {
  const t = await tenancyOf(actorEmail);
  await connectDB();
  const rows = await Project.find(companyScope(t)).select("id").lean<Array<{ id: string }>>();
  return rows.map((r) => r.id).filter(Boolean);
}

export async function enterpriseProjectIds(): Promise<Set<string>> {
  await connectDB();
  const rows = await Project.find({ companyId: { $nin: [null, ""] } }).select("id").lean<Array<{ id: string }>>();
  return new Set(rows.map((r) => r.id).filter(Boolean));
}

export async function agencyPeopleFilter(): Promise<Record<string, unknown>> {
  const entProjects = Array.from(await enterpriseProjectIds());
  return {
    $and: [
      { $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }] },
      { $or: [{ projectId: { $nin: entProjects } }, { projectId: { $exists: false } }, { projectId: "" }] },
    ],
  };
}

export async function canSeeProject(actorEmail: string, projectId: string): Promise<boolean> {
  const t = await tenancyOf(actorEmail);
  await connectDB();
  const p = await Project.findOne({ id: projectId }).select("companyId").lean<{ companyId?: string } | null>();
  if (!p) return false;
  const owner = p.companyId || "";
  return t.kind === "enterprise" ? owner === t.companyId : owner === "";
}
