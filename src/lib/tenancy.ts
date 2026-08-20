import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

// One rule for "whose data is this?", applied wherever a query would otherwise sweep the
// whole database.
//
// The agency and each enterprise company are separate tenants that happen to share the
// same collections. Every list endpoint therefore needs the same filter, and writing it
// per-route is how one gets forgotten — which is exactly what happened: the Members page
// listed another company's SDRs alongside the agency's own staff.

export type Tenancy =
  | { kind: "agency" }
  | { kind: "enterprise"; companyId: string };

/**
 * Which tenant the acting user belongs to. Unknown/absent actors are treated as agency.
 *
 * A platform admin who has explicitly switched into a company is answered AS that
 * company. Resolving it here rather than per-route is the whole point: every query that
 * already goes through this — projects, members, inbox, templates, infra, reports —
 * follows the switch without being touched, so none can be forgotten and left leaking.
 */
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

/** Whether this actor is currently working inside someone else's workspace. */
export async function activeImpersonation(actorEmail: string): Promise<{ companyId: string; until: string } | null> {
  const e = String(actorEmail || "").trim().toLowerCase();
  if (!e) return null;
  await connectDB();
  const u = await UserModel.findOne({ email: e })
    .select("impersonatingCompanyId impersonatingUntil")
    .lean<{ impersonatingCompanyId?: string; impersonatingUntil?: Date | null } | null>();
  const until = u?.impersonatingUntil ? new Date(u.impersonatingUntil).getTime() : 0;
  if (!u?.impersonatingCompanyId || until <= Date.now()) return null;
  return { companyId: u.impersonatingCompanyId, until: new Date(until).toISOString() };
}

/**
 * Mongo fragment restricting a collection that carries `companyId`.
 *
 * Agency rows predate the field, so "no companyId" and "empty companyId" both mean the
 * agency — matching on absence alone would hide every record written before enterprise
 * existed.
 */
export function companyScope(t: Tenancy): Record<string, unknown> {
  return t.kind === "enterprise"
    ? { companyId: t.companyId }
    : { $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }] };
}

export async function scopeFor(actorEmail: string): Promise<Record<string, unknown>> {
  return companyScope(await tenancyOf(actorEmail));
}

/** The project ids this actor may see — the basis for every cross-project "master" view. */
export async function visibleProjectIds(actorEmail: string): Promise<string[]> {
  const t = await tenancyOf(actorEmail);
  await connectDB();
  const rows = await Project.find(companyScope(t)).select("id").lean<Array<{ id: string }>>();
  return rows.map((r) => r.id).filter(Boolean);
}

/**
 * Project ids owned by an enterprise company.
 *
 * companyScope filters on the field a document carries, which is not enough on its own: a
 * client portal login is auto-provisioned for every project that looks like a client's,
 * and an enterprise company's SDR rows look exactly like that. Those logins were written
 * with no companyId, so they read as agency clients — which is how ABC Technologies' four
 * SDRs kept appearing on the agency's Members page under @thyleads.com addresses.
 *
 * Ownership lives on the project, so anything that lists people has to be able to ask.
 */
export async function enterpriseProjectIds(): Promise<Set<string>> {
  await connectDB();
  const rows = await Project.find({ companyId: { $nin: [null, ""] } }).select("id").lean<Array<{ id: string }>>();
  return new Set(rows.map((r) => r.id).filter(Boolean));
}

/** Mongo fragment excluding people who belong to an enterprise, however they are marked. */
export async function agencyPeopleFilter(): Promise<Record<string, unknown>> {
  const entProjects = Array.from(await enterpriseProjectIds());
  return {
    $and: [
      { $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }] },
      { $or: [{ projectId: { $nin: entProjects } }, { projectId: { $exists: false } }, { projectId: "" }] },
    ],
  };
}

/** True when this actor may see a specific project. */
export async function canSeeProject(actorEmail: string, projectId: string): Promise<boolean> {
  const t = await tenancyOf(actorEmail);
  await connectDB();
  const p = await Project.findOne({ id: projectId }).select("companyId").lean<{ companyId?: string } | null>();
  if (!p) return false;
  const owner = p.companyId || "";
  return t.kind === "enterprise" ? owner === t.companyId : owner === "";
}
