import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { connectDB } from "@/lib/mongodb";
import { normalizeRegion } from "@/lib/enterprise";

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
  if (companyId && me?.entRole === "ae") {
    const region = normalizeRegion(me.region || "");
    if (!region) return NOTHING;
    const mine = await companyMeetingFilter(companyId);
    return { $and: [mine, { geo: new RegExp(`^\\s*${region.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") }] };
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
