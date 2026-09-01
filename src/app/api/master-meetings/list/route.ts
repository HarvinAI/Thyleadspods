import { NextRequest, NextResponse } from "next/server";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import MasterMeeting from "@/lib/models/master-meeting";
import Project from "@/lib/models/project";

export const maxDuration = 30;

type MeetingRow = {
  id: string; clientName: string; month: string; year: number; geo: string; salesRep: string;
  outreachStatus: string; meetingDate: string; meetingTime: string; meetingStatus: string;
  meetingLink: string; companyName: string; contactName: string; contactTitle: string;
  contactEmail: string; contactNumber: string;
};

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
async function tenantScope(actorEmail: string): Promise<Record<string, unknown>> {
  const NOTHING = { clientName: { $in: [] as string[] } };
  const me = await UserModel.findOne({ email: actorEmail })
    .select("accountType companyId")
    .lean<{ accountType?: string; companyId?: string } | null>();

  const companyId = me?.accountType === "enterprise" ? String(me.companyId || "").trim() : "";

  if (companyId) {
    const [projects, colleagues] = await Promise.all([
      Project.find({ companyId }).select("clientName").lean<{ clientName?: string }[]>(),
      UserModel.find({ companyId }).select("email").lean<{ email?: string }[]>(),
    ]);
    const names = projects.map((p) => String(p.clientName || "").trim()).filter(Boolean);
    const emails = colleagues.map((u) => String(u.email || "").toLowerCase().trim()).filter(Boolean);
    const or: Record<string, unknown>[] = [];
    if (names.length > 0) or.push({ clientName: { $in: names } });
    if (emails.length > 0) or.push({ importedBy: { $in: emails } });
    return or.length > 0 ? { $or: or } : NOTHING;
  }

  // Agency side. The same wall in the other direction: a tenant's meetings are theirs,
  // and listing them among the agency's own clients is the leak reversed.
  const entProjects = await Project.find({ companyId: { $exists: true, $nin: ["", null] } })
    .select("clientName")
    .lean<{ clientName?: string }[]>();
  const entNames = Array.from(new Set(entProjects.map((p) => String(p.clientName || "").trim()).filter(Boolean)));
  return entNames.length > 0 ? { clientName: { $nin: entNames } } : {};
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await actorTabAccess(actor, "master-meetings"))) {
    return NextResponse.json({ error: "Forbidden — admins only" }, { status: 403 });
  }
  await connectDB();
  const rows = await MasterMeeting.find(await tenantScope(actor))
    .select("id clientName month year geo salesRep outreachStatus meetingDate meetingTime meetingStatus meetingLink companyName contactName contactTitle contactEmail contactNumber")
    .lean<MeetingRow[]>();
  return NextResponse.json({ meetings: rows });
}
