import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

/**
 * Who is asking, and what they are therefore allowed to see.
 *
 * Isolation used to be a habit: every route remembered, or did not remember, to add its
 * own filter. 272 of 302 route files open a model directly and 22 mention a tenant at
 * all, so "remembered" was doing a great deal of work — /api/details answered find({})
 * to anyone holding the URL, and master-meetings served every client's book to whoever
 * could open the page.
 *
 * A filter you have to remember is a filter that will eventually be forgotten. This makes
 * the question answerable once, in one place, so a route can ask what it may see instead
 * of being trusted to know.
 *
 * The one rule that matters: an actor we cannot identify resolves to `none`, and `none`
 * matches nothing. Failing shut is the entire point — every leak found so far came from
 * an unfiltered query returning everything, never from one returning too little.
 */
export type Tenant =
  | { kind: "agency"; email: string; role: string }
  | { kind: "client"; email: string; role: string; projectIds: string[] }
  | { kind: "none"; email: string; role: string };

/** A filter that deliberately matches no document. */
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
  // A rejected or still-pending account is not yet anybody.
  if (u.status && u.status !== "approved") return { kind: "none", email, role: "" };

  const role = String(u.role || "");
  if (role === "superadmin" || role === "admin" || role === "pod") {
    return { kind: "agency", email, role };
  }

  if (role === "client") {
    // A client sees the project they belong to, plus any they were explicitly granted.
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

/**
 * Which projects this tenant may read, as a Project query.
 *
 * The agency sees its own clients and never another company's workspace — that is what
 * AGENCY_PROJECTS is for, and why it is applied here rather than left to each caller.
 */
export function projectQueryFor(t: Tenant): Record<string, unknown> {
  if (t.kind === "agency") return { ...AGENCY_PROJECTS };
  if (t.kind === "client") {
    if (t.projectIds.length === 0) return MATCH_NOTHING;
    return { id: { $in: t.projectIds } };
  }
  return MATCH_NOTHING;
}

/**
 * Which documents this tenant may read, for any collection keyed by `projectId`.
 *
 * The agency case needs the live project list because agency-ness lives on the Project,
 * not on the row — a meeting carries a projectId and nothing else, so "is this ours?" can
 * only be answered by asking which projects are.
 */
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

/** May this tenant write to this project's data? */
export async function canWriteProject(t: Tenant, projectId: string): Promise<boolean> {
  const pid = String(projectId || "").trim();
  if (!pid || t.kind === "none") return false;
  if (t.kind === "client") return t.projectIds.includes(pid);
  await connectDB();
  const p = await Project.findOne({ id: pid }).select("companyId").lean<{ companyId?: string } | null>();
  // A project we have never heard of is not a reason to allow the write, and one belonging
  // to a company workspace is not ours to touch.
  return !!p && String(p.companyId || "").trim() === "";
}
