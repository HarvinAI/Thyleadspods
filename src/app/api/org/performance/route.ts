import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { resolveOrgForActor } from "@/lib/org";
import { getWeeklyTargetFromMonthly, getExpectedMeetingsToDate, getHealthPercent } from "@/lib/week-range";

export const dynamic = "force-dynamic";

type MeetingDoc = { id?: string; orgOutcome?: string; month?: string; year?: number; companyName?: string; contactName?: string; meetingDate?: string; orgAssignee?: string };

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

  const monthParam = (req.nextUrl.searchParams.get("month") || "").trim(); // "", "all" or comma-separated month names
  const months = monthParam && monthParam !== "all" ? monthParam.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const yearRaw = Number(req.nextUrl.searchParams.get("year") || 0);
  const year = Number.isFinite(yearRaw) && yearRaw > 0 ? yearRaw : 0;

  const query: Record<string, unknown> = { projectId: ctx.projectId };
  if (months.length === 1) query.month = months[0];
  else if (months.length > 1) query.month = { $in: months };
  if (year) query.year = year;

  const [memberDocs, meetings] = await Promise.all([
    UserModel.find({ orgId: ctx.orgId, orgRole: "member" }).select("email name memberTarget").lean<{ email?: string; name?: string; memberTarget?: number }[]>(),
    ClientDetail.find(query).select("id orgOutcome month year companyName contactName meetingDate orgAssignee").lean<MeetingDoc[]>(),
  ]);

  const memberSet = new Set(memberDocs.map((m) => (m.email || "").toLowerCase()));
  // A member's numbers come from the OUTCOME they set (client onboarded / lost),
  // not Thyleads' meeting status. "Closed" = onboarded; pipeline = still pending.
  type Agg = { assigned: number; onboarded: number; lost: number; pending: number };
  const blank = (): Agg => ({ assigned: 0, onboarded: 0, lost: 0, pending: 0 });
  const byMember = new Map<string, Agg>();
  const unassigned = blank();

  for (const m of meetings) {
    const assignee = (m.orgAssignee || "").toLowerCase();
    const bucket = assignee && memberSet.has(assignee) ? (byMember.get(assignee) || blank()) : unassigned;
    bucket.assigned++;
    const oc = m.orgOutcome || "";
    if (oc === "onboarded") bucket.onboarded++;
    else if (oc === "lost") bucket.lost++;
    else bucket.pending++;
    if (assignee && memberSet.has(assignee)) byMember.set(assignee, bucket);
  }

  const members = memberDocs.map((m) => {
    const email = (m.email || "").toLowerCase();
    const agg = byMember.get(email) || blank();
    const target = Math.max(0, Number(m.memberTarget) || 0);
    const weeklyTarget = getWeeklyTargetFromMonthly(target);
    const expected = getExpectedMeetingsToDate(target);
    const completionPct = target > 0 ? Math.round((agg.onboarded / target) * 100) : 0;
    const healthPct = getHealthPercent(agg.onboarded, target);
    return {
      email,
      name: m.name || email.split("@")[0],
      target,
      weeklyTarget,
      assigned: agg.assigned,
      closed: agg.onboarded,
      onboarded: agg.onboarded,
      lost: agg.lost,
      scheduled: 0,
      pipeline: agg.pending,
      completionPct,
      expected,
      health: target > 0 ? healthStatus(healthPct) : null,
      healthPct,
    };
  }).sort((a, b) => b.onboarded - a.onboarded || b.assigned - a.assigned);

  return NextResponse.json({
    org: { orgId: ctx.orgId, projectId: ctx.projectId, month: monthParam || "all", year },
    members,
    unassigned: { assigned: unassigned.assigned, closed: unassigned.onboarded, scheduled: 0, pipeline: unassigned.pending },
    totalMeetings: meetings.length,
  });
}
