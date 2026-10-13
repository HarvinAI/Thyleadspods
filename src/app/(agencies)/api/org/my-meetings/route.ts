import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";

export const dynamic = "force-dynamic";

type MeetingDoc = { id?: string; meetingStatus?: string; orgOutcome?: string; month?: string; year?: number; companyName?: string; contactName?: string; meetingDate?: string; contactEmail?: string };

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const u = await UserModel.findOne({ email: actor, orgRole: "member" }).select("orgId projectId name memberTarget").lean<{ orgId?: string; projectId?: string; name?: string; memberTarget?: number }>();
  if (!u?.projectId) return NextResponse.json({ error: "Not a team member" }, { status: 403 });

  const monthParam = (req.nextUrl.searchParams.get("month") || "").trim();
  const months = monthParam && monthParam !== "all" ? monthParam.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const yearRaw = Number(req.nextUrl.searchParams.get("year") || 0);
  const query: Record<string, unknown> = { projectId: u.projectId, orgAssignee: actor };
  if (months.length === 1) query.month = months[0];
  else if (months.length > 1) query.month = { $in: months };
  if (Number.isFinite(yearRaw) && yearRaw > 0) query.year = yearRaw;

  const docs = await ClientDetail.find(query).select("id orgOutcome month year companyName contactName meetingDate contactEmail").lean<MeetingDoc[]>();
  const meetings = docs.map((m) => ({
    id: m.id || "",
    company: m.companyName || "",
    contact: m.contactName || "",
    email: m.contactEmail || "",
    date: m.meetingDate || "",
    outcome: m.orgOutcome || "",
  })).filter((m) => m.id);

  const closed = meetings.filter((m) => m.outcome === "onboarded").length;
  return NextResponse.json({
    member: { name: u.name || actor.split("@")[0], target: Math.max(0, Number(u.memberTarget) || 0) },
    meetings,
    total: meetings.length,
    closed,
  });
}
