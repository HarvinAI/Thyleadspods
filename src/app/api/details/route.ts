import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import { nextMeetingId, isNewFormatMeetingId } from "@/lib/meeting-id";
import { runOnceAwait } from "@/lib/background-sync";
import { carryForwardPipeline } from "@/lib/pipeline-carryover";
import { meetingMonthYear } from "@/lib/meeting-month";

export async function GET() {
  await connectDB();
  await runOnceAwait("pipeline-carryover", 60 * 60_000, () => carryForwardPipeline()).catch(() => {});
  const details = await ClientDetail.find({}).lean();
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
  const { projectId, detail } = await req.json();
  if (!projectId || !detail?.id) {
    return NextResponse.json({ error: "projectId and detail.id required" }, { status: 400 });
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

  // Keep the label with the fact. month/year are a description of meetingDate, and
  // storing them independently let a meeting dated in September be filed under August —
  // which is exactly how one turned up in today's list wearing another month's name.
  const { month, year } = meetingMonthYear(detail.meetingDate, detail.month, detail.year);
  const finalDetail = { ...detail, meetingId, ...(month ? { month, year } : {}) };

  await ClientDetail.findOneAndUpdate(
    { projectId, id: detail.id },
    { $set: { projectId, ...finalDetail } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return NextResponse.json({ ok: true, detail: finalDetail });
}

export async function PATCH(req: NextRequest) {
  await connectDB();
  const { projectId, detailId, data } = await req.json();
  if (!projectId || !detailId) {
    return NextResponse.json({ error: "projectId and detailId required" }, { status: 400 });
  }
  // A partial update that moves the date has to move the label with it; one that does not
  // mention the date must leave both alone.
  const patch = { ...(data || {}) } as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(patch, "meetingDate")) {
    const my = meetingMonthYear(String(patch.meetingDate || ""), undefined, undefined);
    if (my.month) { patch.month = my.month; patch.year = my.year; }
  }
  await ClientDetail.findOneAndUpdate({ projectId, id: detailId }, { $set: patch });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  await connectDB();
  const projectId = req.nextUrl.searchParams.get("projectId");
  const detailId = req.nextUrl.searchParams.get("detailId");
  if (!projectId || !detailId) {
    return NextResponse.json({ error: "projectId and detailId required" }, { status: 400 });
  }
  await ClientDetail.deleteOne({ projectId, id: detailId });
  return NextResponse.json({ ok: true });
}
