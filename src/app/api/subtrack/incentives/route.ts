import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import Project from "@/lib/models/project";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";
import { subtrackGuard } from "@/lib/subtrack/access";
import type { Meeting } from "@/lib/subtrack/types";

export const dynamic = "force-dynamic";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type Raw = {
  projectId: string; id?: string; meetingId?: string; clientName?: string; companyName?: string; contactName?: string; contactTitle?: string; salesRep?: string;
  meetingDate?: string; meetingTime?: string; meetingStatus?: string; outreachStatus?: string; geo?: string; month?: string; year?: number | string;
};

export async function GET(req: NextRequest) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  await connectDB();
  const projects = await Project.find(AGENCY_PROJECTS).select("id").lean<Array<{ id: string }>>();
  const ids = projects.map((p) => p.id).filter((id) => id && !id.startsWith("demo"));
  const rows = await ClientDetail.find({ projectId: { $in: ids } })
    .select("projectId id meetingId clientName companyName contactName contactTitle salesRep meetingDate meetingTime meetingStatus outreachStatus geo month year")
    .lean<Raw[]>();
  const meetings: Meeting[] = [];
  for (const m of rows) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(m.meetingDate || "") ? String(m.meetingDate) : "";
    let ym = date.slice(0, 7);
    if (!ym && m.month && m.year) {
      const mi = MONTHS.indexOf(String(m.month));
      if (mi >= 0) ym = `${m.year}-${String(mi + 1).padStart(2, "0")}`;
    }
    if (!ym) continue;
    meetings.push({
      id: `${m.projectId}:${m.id || m.meetingId}`, client: m.clientName || "", company: (m.companyName || "").trim(), contact: (m.contactName || "").trim(),
      title: (m.contactTitle || "").trim(), rep: (m.salesRep || "").trim() || "Unassigned", date, ym, time: m.meetingTime || "", status: m.meetingStatus || "",
      source: m.outreachStatus || "", geo: m.geo || "",
    });
  }
  return NextResponse.json({ meetings, fetchedAt: new Date().toISOString() });
}
