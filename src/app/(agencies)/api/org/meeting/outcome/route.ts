import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { resolveOrgForActor, writeAudit } from "@/lib/agencies/org";
import { ORG_OUTCOME_VALUES } from "@/lib/meeting-status";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { actor?: string; orgId?: string; meetingId?: string; outcome?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  await connectDB();
  const actor = String(body.actor || "").toLowerCase().trim();
  const meetingId = String(body.meetingId || "").trim();
  const outcome = String(body.outcome ?? "").trim();
  if (!meetingId) return NextResponse.json({ error: "meetingId required" }, { status: 400 });
  if (!ORG_OUTCOME_VALUES.includes(outcome)) return NextResponse.json({ error: "Invalid outcome" }, { status: 400 });

  let projectId = "";
  let orgId = "";
  let asMember = false;
  const ctx = await resolveOrgForActor(actor, body.orgId);
  if (ctx) {
    projectId = ctx.projectId;
    orgId = ctx.orgId;
  } else {
    const u = await UserModel.findOne({ email: actor, orgRole: "member" }).select("orgId projectId").lean<{ orgId?: string; projectId?: string }>();
    if (!u?.projectId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const owns = await ClientDetail.findOne({ projectId: u.projectId, id: meetingId, orgAssignee: actor }).select("_id").lean<{ _id: unknown }>();
    if (!owns) return NextResponse.json({ error: "This meeting isn't assigned to you" }, { status: 403 });
    projectId = u.projectId;
    orgId = u.orgId || u.projectId;
    asMember = true;
  }

  const res = await ClientDetail.updateOne({ projectId, id: meetingId }, { $set: { orgOutcome: outcome } });
  if (res.matchedCount === 0) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });

  await writeAudit({ orgId, projectId, actorEmail: actor, action: "meeting.outcome", targetEmail: asMember ? actor : "", meta: { meetingId, outcome } });

  return NextResponse.json({ ok: true, meetingId, outcome });
}
