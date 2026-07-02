import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { resolveOrgForActor } from "@/lib/org";
import { getWeeklyTargetFromMonthly, getExpectedMeetingsToDate, getHealthPercent } from "@/lib/week-range";

export const dynamic = "force-dynamic";

type MeetingDoc = { id?: string; meetingStatus?: string; month?: string; year?: number; companyName?: string; contactName?: string; meetingDate?: string; orgAssignee?: string };

function healthStatus(pct: number): "green" | "amber" | "red" {
  if (pct >= 75) return "green";
  if (pct >= 50) return "amber";
  return "red";
}

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const orgIdParam = req.nextUrl.searchParams.get("orgId") || undefined;
  const ctx = await resolveOrgForActor(actor, orgIdParam);
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const month = (req.nextUrl.searchParams.get("month") || "").trim(); // "" or "all" => all months
  const yearRaw = Number(req.nextUrl.searchParams.get("year") || 0);
  const year = Number.isFinite(yearRaw) && yearRaw > 0 ? yearRaw : 0;

  const query: Record<string, unknown> = { projectId: ctx.projectId };
  if (month && month !== "all") query.month = month;
  if (year) query.year = year;

  const [memberDocs, meetings] = await Promise.all([
    UserModel.find({ orgId: ctx.orgId, orgRole: "member" }).select("email name memberTarget").lean<{ email?: string; name?: string; memberTarget?: number }[]>(),
    ClientDetail.find(query).select("id meetingStatus month year companyName contactName meetingDate orgAssignee").lean<MeetingDoc[]>(),
  ]);

  const memberSet = new Set(memberDocs.map((m) => (m.email || "").toLowerCase()));
  type Agg = { assigned: number; closed: number; scheduled: number; pipeline: number };
  const blank = (): Agg => ({ assigned: 0, closed: 0, scheduled: 0, pipeline: 0 });
  const byMember = new Map<string, Agg>();
  const unassigned = blank();

  for (const m of meetings) {
    const assignee = (m.orgAssignee || "").toLowerCase();
    const bucket = assignee && memberSet.has(assignee) ? (byMember.get(assignee) || blank()) : unassigned;
    bucket.assigned++;
    const st = m.meetingStatus || "";
    if (st === "done") bucket.closed++;
    else if (st === "scheduled") bucket.scheduled++;
    else if (st === "pipeline") bucket.pipeline++;
    if (assignee && memberSet.has(assignee)) byMember.set(assignee, bucket);
  }

  const members = memberDocs.map((m) => {
    const email = (m.email || "").toLowerCase();
    const agg = byMember.get(email) || blank();
    const target = Math.max(0, Number(m.memberTarget) || 0);
    const weeklyTarget = getWeeklyTargetFromMonthly(target);
    const expected = getExpectedMeetingsToDate(target);
    const completionPct = target > 0 ? Math.round((agg.closed / target) * 100) : 0;
    const healthPct = getHealthPercent(agg.closed, target);
    return {
      email,
      name: m.name || email.split("@")[0],
      target,
      weeklyTarget,
      assigned: agg.assigned,
      closed: agg.closed,
      scheduled: agg.scheduled,
      pipeline: agg.pipeline,
      completionPct,
      expected,
      health: target > 0 ? healthStatus(healthPct) : null,
      healthPct,
    };
  }).sort((a, b) => b.closed - a.closed || b.assigned - a.assigned);

  const meetingList = meetings.map((m) => ({
    id: m.id || "",
    company: m.companyName || "",
    contact: m.contactName || "",
    date: m.meetingDate || "",
    status: m.meetingStatus || "",
    assignee: (m.orgAssignee || "").toLowerCase(),
  })).filter((m) => m.id).slice(0, 1000);

  return NextResponse.json({
    org: { orgId: ctx.orgId, projectId: ctx.projectId, month: month || "all", year },
    members,
    unassigned,
    meetings: meetingList,
    totalMeetings: meetings.length,
  });
}
