import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import { nextMeetingId, isNewFormatMeetingId } from "@/lib/meeting-id";
import { runOnceAwait } from "@/lib/background-sync";
import { carryForwardPipeline } from "@/lib/pipeline-carryover";
import { detailScope, canWriteProjectMeetings, canAssignMeetings } from "@/lib/meeting-scope";

export async function GET(req: NextRequest) {
  await connectDB();
  await runOnceAwait("pipeline-carryover", 60 * 60_000, () => carryForwardPipeline()).catch(() => {});
  // Who is asking decides what comes back. This route used to take no actor at all and
  // answer `find({})` — every meeting for every client, to anyone who knew the URL.
  const scope = await detailScope((req.nextUrl.searchParams.get("actor") || "").trim());
  if (!scope) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const details = await ClientDetail.find(scope).lean();
  const map: Record<string, unknown[]> = {};
  for (const d of details as unknown as Array<Record<string, unknown> & { projectId: string }>) {
    const { projectId, _id, __v, createdAt, updatedAt, ...rest } = d;
    void _id; void __v; void createdAt; void updatedAt;
    (map[projectId] ||= []).push(rest);
  }
  return NextResponse.json({ details: map });
}

export async function POST(req: NextRequest) {
  await connectDB();
  const { projectId, detail, actor } = await req.json();
  if (!projectId || !detail?.id) {
    return NextResponse.json({ error: "projectId and detail.id required" }, { status: 400 });
  }
  if (!(await canWriteProjectMeetings(String(actor || ""), String(projectId)))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const existing = await ClientDetail
    .findOne({ projectId, id: detail.id })
    .select("meetingId")
    .lean<{ meetingId?: string } | null>();

  const existingMeetingId = (existing?.meetingId || "").trim();
  const incomingMeetingId = typeof detail.meetingId === "string" ? detail.meetingId.trim() : "";

  let meetingId = "";
  if (existingMeetingId && isNewFormatMeetingId(existingMeetingId)) {
    meetingId = existingMeetingId;
  } else if (incomingMeetingId && isNewFormatMeetingId(incomingMeetingId)) {
    meetingId = incomingMeetingId;
  } else {
    meetingId = await nextMeetingId(detail.clientName);
  }

  const finalDetail = { ...detail, meetingId };

  await ClientDetail.findOneAndUpdate(
    { projectId, id: detail.id },
    { $set: { projectId, ...finalDetail } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return NextResponse.json({ ok: true, detail: finalDetail });
}

export async function PATCH(req: NextRequest) {
  await connectDB();
  const { projectId, detailId, data, actor } = await req.json();
  if (!projectId || !detailId) {
    return NextResponse.json({ error: "projectId and detailId required" }, { status: 400 });
  }
  if (!(await canWriteProjectMeetings(String(actor || ""), String(projectId)))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // Being able to edit a meeting is not the same as being able to decide whose it is.
  // An AE writes up the calls they were given; they do not get to hand themselves
  // another one, or pass one to a colleague.
  if (data && Object.prototype.hasOwnProperty.call(data, "assignedAe") && !(await canAssignMeetings(String(actor || "")))) {
    return NextResponse.json({ error: "Only an SDR or the workspace admin can assign a meeting" }, { status: 403 });
  }
  await ClientDetail.findOneAndUpdate({ projectId, id: detailId }, { $set: data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  await connectDB();
  const projectId = req.nextUrl.searchParams.get("projectId");
  const detailId = req.nextUrl.searchParams.get("detailId");
  if (!projectId || !detailId) {
    return NextResponse.json({ error: "projectId and detailId required" }, { status: 400 });
  }
  if (!(await canWriteProjectMeetings(req.nextUrl.searchParams.get("actor") || "", projectId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await ClientDetail.deleteOne({ projectId, id: detailId });
  return NextResponse.json({ ok: true });
}
