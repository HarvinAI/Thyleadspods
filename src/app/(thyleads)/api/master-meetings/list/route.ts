import { NextRequest, NextResponse } from "next/server";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import MasterMeeting from "@/lib/models/master-meeting";
import { tenantScope } from "@/lib/meeting-scope";

export const maxDuration = 30;

type MeetingRow = {
  id: string; clientName: string; month: string; year: number; geo: string; salesRep: string;
  outreachStatus: string; meetingDate: string; meetingTime: string; meetingStatus: string;
  meetingLink: string; companyName: string; contactName: string; contactTitle: string;
  contactEmail: string; contactNumber: string;
  notes?: Array<{ by: string; byName: string; text: string; at: string }>;
};

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await actorTabAccess(actor, "master-meetings"))) {
    return NextResponse.json({ error: "Forbidden — admins only" }, { status: 403 });
  }
  await connectDB();
  const rows = await MasterMeeting.find(await tenantScope(actor))
    .select("id clientName month year geo salesRep outreachStatus meetingDate meetingTime meetingStatus meetingLink companyName contactName contactTitle contactEmail contactNumber notes")
    .lean<MeetingRow[]>();
  return NextResponse.json({ meetings: rows });
}
