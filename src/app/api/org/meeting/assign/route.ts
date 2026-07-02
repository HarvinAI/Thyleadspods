import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { resolveOrgForActor, writeAudit } from "@/lib/org";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { actor?: string; orgId?: string; meetingId?: string; memberEmail?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  await connectDB();
  const actor = String(body.actor || "").toLowerCase().trim();
  const ctx = await resolveOrgForActor(actor, body.orgId);
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const meetingId = String(body.meetingId || "").trim();
  const memberEmail = String(body.memberEmail || "").toLowerCase().trim();
  if (!meetingId) return NextResponse.json({ error: "meetingId required" }, { status: 400 });

  // memberEmail may be empty to un-assign; otherwise it must be a member of this org.
  if (memberEmail) {
    const member = await UserModel.findOne({ email: memberEmail, orgId: ctx.orgId, orgRole: "member" }).select("_id").lean<{ _id: unknown }>();
    if (!member) return NextResponse.json({ error: "That person is not a member of this organization" }, { status: 400 });
  }

  const res = await ClientDetail.updateOne({ projectId: ctx.projectId, id: meetingId }, { $set: { orgAssignee: memberEmail, orgAssignedAt: memberEmail ? new Date() : null } });
  if (res.matchedCount === 0) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });

  await writeAudit({ orgId: ctx.orgId, projectId: ctx.projectId, actorEmail: actor, action: memberEmail ? "meeting.assigned" : "meeting.unassigned", targetEmail: memberEmail, meta: { meetingId } });

  return NextResponse.json({ ok: true, meetingId, memberEmail });
}
