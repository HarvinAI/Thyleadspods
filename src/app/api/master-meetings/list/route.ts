import { NextRequest, NextResponse } from "next/server";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import MasterMeeting from "@/lib/models/master-meeting";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 30;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type MeetingRow = {
  id: string; clientName: string; month: string; year: number; geo: string; salesRep: string;
  outreachStatus: string; meetingDate: string; meetingTime: string; meetingStatus: string;
  meetingLink: string; companyName: string; contactName: string; contactTitle: string;
  contactEmail: string; contactNumber: string;
};

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const role = await actorRole(actor);
  if (!(await actorTabAccess(actor, "master-meetings"))) {
    return NextResponse.json({ error: "Forbidden — admins only" }, { status: 403 });
  }
  await connectDB();
  const rows = await MasterMeeting.find({})
    .select("id clientName month year geo salesRep outreachStatus meetingDate meetingTime meetingStatus meetingLink companyName contactName contactTitle contactEmail contactNumber")
    .lean<MeetingRow[]>();
  return NextResponse.json({ meetings: rows });
}
