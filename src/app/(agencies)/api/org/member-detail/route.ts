import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { resolveOrgForActor } from "@/lib/agencies/org";
import { getWeeklyTargetFromMonthly } from "@/lib/week-range";

export const dynamic = "force-dynamic";

type MeetingDoc = {
  id?: string; companyName?: string; contactName?: string; contactEmail?: string; contactNumber?: string; contactTitle?: string;
  meetingDate?: string; meetingStatus?: string; orgOutcome?: string; orgAssignedAt?: Date; salesRep?: string; geo?: string;
};

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const orgIdParam = req.nextUrl.searchParams.get("orgId") || undefined;
  const memberEmail = (req.nextUrl.searchParams.get("memberEmail") || "").toLowerCase().trim();
  const ctx = await resolveOrgForActor(actor, orgIdParam);
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!memberEmail) return NextResponse.json({ error: "memberEmail required" }, { status: 400 });

  const member = await UserModel.findOne({ email: memberEmail, orgId: ctx.orgId, orgRole: "member" }).select("email name memberTarget lastLoginAt createdAt invitedAt verified").lean<{ email?: string; name?: string; memberTarget?: number; lastLoginAt?: Date; createdAt?: Date; invitedAt?: Date; verified?: boolean }>();
  if (!member) return NextResponse.json({ error: "Member not found in this organization" }, { status: 404 });

  const docs = await ClientDetail.find({ projectId: ctx.projectId, orgAssignee: memberEmail })
    .select("id companyName contactName contactEmail contactNumber contactTitle meetingDate meetingStatus orgOutcome orgAssignedAt salesRep geo")
    .sort({ orgAssignedAt: -1 })
    .lean<MeetingDoc[]>();

  const companies = docs.map((m) => ({
    id: m.id || "",
    company: m.companyName || "",
    domain: (m.contactEmail || "").split("@")[1] || "",
    contact: m.contactName || "",
    contactTitle: m.contactTitle || "",
    contactEmail: m.contactEmail || "",
    contactNumber: m.contactNumber || "",
    geo: m.geo || "",
    thyleadsRep: m.salesRep || "",
    meetingDate: m.meetingDate || "",
    outcome: m.orgOutcome || "",
    assignedAt: m.orgAssignedAt || null,
  })).filter((c) => c.id);

  const onboarded = companies.filter((c) => c.outcome === "onboarded").length;
  const lost = companies.filter((c) => c.outcome === "lost").length;
  const target = Math.max(0, Number(member.memberTarget) || 0);

  return NextResponse.json({
    member: {
      email: member.email || memberEmail,
      name: member.name || memberEmail.split("@")[0],
      target,
      weeklyTarget: getWeeklyTargetFromMonthly(target),
      status: member.verified ? "active" : "invited",
      lastLoginAt: member.lastLoginAt || null,
      invitedAt: member.invitedAt || null,
      createdAt: member.createdAt || null,
    },
    stats: { assigned: companies.length, onboarded, lost, pending: companies.length - onboarded - lost },
    companies,
  });
}
