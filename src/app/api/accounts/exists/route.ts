import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ProjectAccount from "@/lib/models/project-account";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/agencies/portal-access";
import { isDemoProject } from "@/lib/thyleads/demo-data";
import { resolveMeetingAccounts, meetingAccountKey, type MeetingKey } from "@/lib/meeting-account-link";
import { resolveMeetingHarvest } from "@/lib/meeting-harvest-link";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").trim().toLowerCase();
  const projectId = String(body.projectId || "").trim();
  const domains: string[] = Array.isArray(body.domains)
    ? Array.from(new Set(body.domains.map((d: unknown) => String(d || "").toLowerCase().trim()).filter(Boolean)))
    : [];
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    if (!(await clientOwnsProject(actor, projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const meetings: MeetingKey[] = Array.isArray(body.meetings)
    ? (body.meetings as Array<{ email?: unknown; companyName?: unknown }>).map((m) => ({
        email: String(m?.email || ""),
        companyName: String(m?.companyName || ""),
      }))
    : [];

  if (isDemoProject(projectId)) return NextResponse.json({ domains: [], resolved: {}, harvest: {} });
  if (domains.length === 0 && meetings.length === 0) return NextResponse.json({ domains: [], resolved: {}, harvest: {} });

  await connectDB();

  const resolved = meetings.length ? await resolveMeetingAccounts(projectId, meetings) : {};
  // Meetings with no account in the project: their company from the Harvest DB, so the row can still open a page.
  const unmatched = meetings.filter((m) => !resolved[meetingAccountKey(m)]);
  const harvest = unmatched.length ? await resolveMeetingHarvest(unmatched).catch(() => ({})) : {};

  const rows = domains.length
    ? await ProjectAccount.find({ projectId, domain: { $in: domains } }).select("domain").lean<{ domain?: string }[]>()
    : [];
  const found = Array.from(new Set(rows.map((r) => (r.domain || "").toLowerCase()).filter(Boolean)));
  return NextResponse.json({ domains: found, resolved, harvest });
}
