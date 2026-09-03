import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { connectDB } from "@/lib/mongodb";

/**
 * The projects one company owns.
 *
 * The join between a company and its meeting records. ClientDetail carries no companyId —
 * anything asking "which rows are this company's?" has to come through here, or it asks
 * for a field that is not on the document and quietly gets nothing back.
 */
export async function companyProjectIds(companyId: string): Promise<string[]> {
  const id = String(companyId || "").trim();
  if (!id) return [];
  await connectDB();
  const rows = await Project.find({ companyId: id }).select("id").lean<{ id?: string }[]>();
  return rows.map((p) => String(p.id || "").trim()).filter(Boolean);
}

/** Every meeting belonging to one company, however it got filed there. */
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

/**
 * Which meetings this actor is allowed to see.
 *
 * The tab check is a PERMISSION, not a boundary — it answers "may you open this page",
 * not "whose rows are these". `tabsForEnterpriseRole("ent_admin")` grants
 * "master-meetings", so an unscoped `find({})` handed every company that signed up the
 * agency's entire meeting book: client names, contacts, job titles and their business
 * email addresses. A tenant boundary has to be applied to the query itself.
 *
 * MasterMeeting carries no companyId of its own — the row is joined to a tenant only by
 * `clientName` (an SDR project is named after its rep) and by `importedBy`. So a
 * company's meetings are the ones filed under one of its projects, plus the ones its own
 * people imported. An enterprise actor we cannot resolve gets nothing rather than
 * everything: this is exactly the query where failing open is the bug.
 */
export async function tenantScope(actorEmail: string): Promise<Record<string, unknown>> {
  const NOTHING = { clientName: { $in: [] as string[] } };
  const me = await UserModel.findOne({ email: actorEmail })
    .select("accountType companyId entRole region")
    .lean<{ accountType?: string; companyId?: string; entRole?: string; region?: string } | null>();

  const companyId = me?.accountType === "enterprise" ? String(me.companyId || "").trim() : "";

  // An AE is narrower again: inside their company, only the region they were put on. The
  // region is matched case-insensitively because it is typed by hand at both ends — the
  // SDR types it onto the AE, and it arrives on the meeting from a spreadsheet column.
  // An AE with no region sees nothing, for the same reason the company scope fails shut.
  // Same rule as the meeting records: an AE sees what was handed to them. An imported
  // sheet row carries no assignment, so an AE sees none of them — which is right, since
  // nobody has said any of those calls are theirs.
  if (companyId && me?.entRole === "ae") {
    const mine = await companyMeetingFilter(companyId);
    return { $and: [mine, { assignedAe: actorEmail }] };
  }

  if (companyId) return companyMeetingFilter(companyId);

  // Agency side. The same wall in the other direction: a tenant's meetings are theirs,
  // and listing them among the agency's own clients is the leak reversed.
  const entProjects = await Project.find({ companyId: { $exists: true, $nin: ["", null] } })
    .select("clientName")
    .lean<{ clientName?: string }[]>();
  const entNames = Array.from(new Set(entProjects.map((p) => String(p.clientName || "").trim()).filter(Boolean)));
  return entNames.length > 0 ? { clientName: { $nin: entNames } } : {};
}

/**
 * The same question for the meeting records themselves.
 *
 * ClientDetail is where a meeting actually lives — for the agency under a client's
 * project, for a company under its SDR's project with `companyId` stamped on it. So this
 * is the boundary that decides what a person opening Meeting Details is shown, and until
 * it existed `/api/details` returned every meeting in the database to anybody who asked.
 *
 * Returns null when the caller cannot be identified at all: the route turns that into a
 * refusal rather than a filter, because "I don't know who you are" must not resolve to
 * "here is everything".
 */
export async function detailScope(actorEmail: string): Promise<Record<string, unknown> | null> {
  const email = String(actorEmail || "").trim().toLowerCase();
  if (!email) return null;
  await connectDB();
  const me = await UserModel.findOne({ email })
    .select("accountType companyId entRole region role")
    .lean<{ accountType?: string; companyId?: string; entRole?: string; region?: string; role?: string } | null>();
  if (!me) return null;

  const companyId = me.accountType === "enterprise" ? String(me.companyId || "").trim() : "";

  // Which PROJECTS the tenancy owns, not which rows claim a companyId.
  //
  // This filtered on `companyId` on the meeting record itself, and ClientDetail has no
  // such field — so the query matched nothing and every enterprise workspace showed an
  // empty Meeting Details. Worse, it looked like a save bug: the SDR added a meeting,
  // saw it sitting in the table from local state, and it vanished on refresh because the
  // reload was the first time the filter was consulted. The row was always written.
  //
  // A meeting belongs to a project, and the project is the thing that carries companyId.
  // Going through projects makes the boundary exact with no field to backfill and no way
  // for a row to be orphaned by a missing stamp.
  const entProjects = await Project.find({ companyId: { $exists: true, $nin: ["", null] } })
    .select("id companyId")
    .lean<{ id?: string; companyId?: string }[]>();

  if (companyId) {
    const mine = entProjects
      .filter((p) => String(p.companyId || "").trim() === companyId)
      .map((p) => String(p.id || "").trim())
      .filter(Boolean);
    // No projects yet means no meetings yet — not "every meeting".
    if (mine.length === 0) return { projectId: { $in: [] as string[] } };

    // An AE sees the meetings that were handed to them, and only those.
    //
    // Region was the first cut at this and it is the wrong unit: it says which patch
    // somebody works, not which calls are theirs. Two AEs can share APAC, and the SDR
    // booking the meeting is the one who knows which of them is taking it. So the
    // assignment on the record is what decides, and an AE with nothing assigned sees
    // nothing rather than everything in their territory.
    if (me.entRole === "ae") return { projectId: { $in: mine }, assignedAe: email };
    return { projectId: { $in: mine } };
  }

  // Agency side: a tenant's meetings are theirs, and listing them among our own clients
  // is the same leak in reverse.
  const entIds = entProjects.map((p) => String(p.id || "").trim()).filter(Boolean);
  return entIds.length > 0 ? { projectId: { $nin: entIds } } : {};
}

/**
 * May this person write to this project's meetings?
 *
 * Reading and writing were both unguarded here, so closing only the read would have left
 * the more damaging half open: anyone with the URL could create, edit or delete a meeting
 * on any client. The rule is the same one reading uses — the project has to be inside the
 * caller's tenancy — asked of the project rather than of the row.
 */
export async function canWriteProjectMeetings(actorEmail: string, projectId: string): Promise<boolean> {
  const email = String(actorEmail || "").trim().toLowerCase();
  const pid = String(projectId || "").trim();
  if (!email || !pid) return false;
  await connectDB();

  const me = await UserModel.findOne({ email }).select("accountType companyId").lean<{ accountType?: string; companyId?: string } | null>();
  if (!me) return false;

  const project = await Project.findOne({ id: pid }).select("companyId").lean<{ companyId?: string } | null>();
  // A project we have never heard of is not a reason to allow the write.
  if (!project) return false;
  const projectCompany = String(project.companyId || "").trim();

  if (me.accountType === "enterprise") {
    const mine = String(me.companyId || "").trim();
    return !!mine && mine === projectCompany;
  }
  // Agency side: our own clients only, never a tenant's.
  return projectCompany === "";
}

/** Who decides whose meeting this is: the head of sales, and the SDRs who book them. */
export async function canAssignMeetings(actorEmail: string): Promise<boolean> {
  const email = String(actorEmail || "").trim().toLowerCase();
  if (!email) return false;
  await connectDB();
  const me = await UserModel.findOne({ email }).select("accountType entRole role").lean<{ accountType?: string; entRole?: string; role?: string } | null>();
  if (!me) return false;
  if (me.accountType !== "enterprise") return me.role === "superadmin" || me.role === "admin";
  return me.entRole === "ent_admin" || me.entRole === "sdr";
}
