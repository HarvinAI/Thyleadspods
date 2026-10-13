import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import { enterpriseActor, companyMembers } from "@/lib/enterprise/enterprise";
import { companyProjectIds } from "@/lib/meeting-scope";
import { loadCompanyTargets, monthKeyOf } from "@/lib/enterprise/member-targets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;


type Detail = {
  salesRep?: string;
  meetingStatus?: string;
  meetingDate?: string;
  contractAmount?: number | string;
  companyName?: string;
  month?: string;
  year?: number;
};

const norm = (s: string): string => String(s || "").trim().toLowerCase();

const PENDING = new Set(["scheduled"]);
const MISSED = new Set(["noShow"]);
const isAchieved = (s: string): boolean => {
  const v = String(s || "").trim();
  return !!v && !PENDING.has(v) && !MISSED.has(v);
};
const isMissed = (s: string): boolean => MISSED.has(String(s || "").trim());

export async function GET(req: NextRequest) {
  const actorEmail = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const actor = await enterpriseActor(actorEmail);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const month = req.nextUrl.searchParams.get("month") || "";
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();

  await connectDB();
  const members = await companyMembers(actor.companyId);
  const thisMonth = monthKeyOf();
  const monthTargets = await loadCompanyTargets(actor.companyId, [thisMonth]);

  const pids = await companyProjectIds(actor.companyId);
  const filter: Record<string, unknown> = { projectId: { $in: pids } };
  if (month) filter.month = month;
  if (year) filter.year = year;
  const details = await ClientDetail.find(filter)
    .select("salesRep meetingStatus meetingDate contractAmount companyName month year")
    .lean<Detail[]>();

  const byRep = new Map<string, Detail[]>();
  for (const d of details) {
    const k = norm(d.salesRep || "");
    if (!k) continue;
    if (!byRep.has(k)) byRep.set(k, []);
    byRep.get(k)!.push(d);
  }

  const now = Date.now();
  const rows = members.map((m) => {
    const keys = [norm(m.name), norm(m.name.split(" ")[0]), norm(m.email.split("@")[0])];
    const mine = keys.flatMap((k) => byRep.get(k) || []);
    const seen = new Set<Detail>();
    const meetings = mine.filter((d) => (seen.has(d) ? false : (seen.add(d), true)));

    const booked = meetings.length;
    const achieved = meetings.filter((d) => isAchieved(d.meetingStatus || "")).length;
    const cancelled = meetings.filter((d) => isMissed(d.meetingStatus || "")).length;
    const pipeline = meetings.reduce((sum, d) => sum + (Number(d.contractAmount) || 0), 0);
    const setThisMonth = monthTargets.get(String(m.email || "").toLowerCase())?.get(thisMonth);
    const monthlyTarget = setThisMonth ? setThisMonth.meetings : m.monthlyTarget || 0;
    const completionPct = monthlyTarget > 0 ? Math.min(999, Math.round((achieved / monthlyTarget) * 100)) : null;

    const recent = meetings.filter((d) => {
      const t = Date.parse(String(d.meetingDate || ""));
      return Number.isFinite(t) && now - t <= 30 * 86_400_000;
    });
    const cancelRate = booked > 0 ? cancelled / booked : 0;
    const health = (() => {
      if (!monthlyTarget && !booked) return "no-data";
      if (completionPct != null && completionPct >= 90) return "strong";
      if (cancelRate > 0.4) return "at-risk";
      if (completionPct != null && completionPct >= 60) return "on-track";
      if (recent.length === 0) return "at-risk";
      return "behind";
    })();

    return {
      email: m.email,
      name: m.name,
      region: m.region,
      entRole: m.entRole,
      monthlyTarget,
      weeklyTarget: m.weeklyTarget,
      completionPct,
      targetAchieved: achieved,
      meetingsBooked: booked,
      pipeline,
      health,
      lastMeetingAt: meetings
        .map((d) => Date.parse(String(d.meetingDate || "")))
        .filter((t) => Number.isFinite(t))
        .sort((a, b) => b - a)[0] || null,
    };
  });

  return NextResponse.json({
    ok: true,
    company: actor.company,
    canAdminister: actor.entRole === "ent_admin",
    month,
    year,
    members: rows,
    totals: {
      sdrs: rows.length,
      monthlyTarget: rows.reduce((a, r) => a + r.monthlyTarget, 0),
      achieved: rows.reduce((a, r) => a + r.targetAchieved, 0),
      pipeline: rows.reduce((a, r) => a + r.pipeline, 0),
    },
  });
}
