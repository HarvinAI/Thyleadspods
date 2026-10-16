import { NextRequest, NextResponse } from "next/server";
import { addDomainsToDnc } from "@/lib/account-dnc";
import { meetingDomainOf } from "@/lib/meeting-account-key";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import { nextMeetingId, isNewFormatMeetingId } from "@/lib/meeting-id";
import { runOnceAwait } from "@/lib/background-sync";
import { carryForwardPipeline } from "@/lib/pipeline-carryover";
import { detailScope, canWriteProjectMeetings, canAssignMeetings } from "@/lib/meeting-scope";
import { meetingMonthYear } from "@/lib/meeting-month";
import Project from "@/lib/models/project";
import { aeConflict } from "@/lib/enterprise/ae-availability";
import { meetingStartOf } from "@/lib/enterprise/ae-meetings";

async function dncIfMeetingHappened(
  projectId: string,
  status: unknown,
  contactEmail: unknown,
  actor: string,
): Promise<void> {
  if (status !== "done") return;
  const domain = meetingDomainOf(String(contactEmail || ""));
  if (!domain) return;
  await addDomainsToDnc(projectId, [domain], actor).catch(() => undefined);
}

export async function GET(req: NextRequest) {
  await connectDB();
  await runOnceAwait("pipeline-carryover", 60 * 60_000, () => carryForwardPipeline()).catch(() => {});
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

  const { month, year } = meetingMonthYear(detail.meetingDate, detail.month, detail.year);
  const finalDetail = { ...detail, meetingId, ...(month ? { month, year } : {}) };

  await ClientDetail.findOneAndUpdate(
    { projectId, id: detail.id },
    { $set: { projectId, ...finalDetail } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  await dncIfMeetingHappened(String(projectId), finalDetail.meetingStatus, finalDetail.contactEmail, String(actor || ""));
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
  if (data && Object.prototype.hasOwnProperty.call(data, "assignedAe") && !(await canAssignMeetings(String(actor || "")))) {
    return NextResponse.json({ error: "Only an SDR or the workspace admin can assign a meeting" }, { status: 403 });
  }
  const patch = { ...(data || {}) } as Record<string, unknown>;
  const touchesSlot = ["assignedAe", "meetingDate", "meetingTime", "meetingAt", "durationMin"].some((k) => Object.prototype.hasOwnProperty.call(patch, k));
  if (touchesSlot && patch.sdrState !== "cancelled") {
    const proj = await Project.findOne({ id: projectId }).select("companyId").lean<{ companyId?: string } | null>();
    if (proj?.companyId) {
      const cur = await ClientDetail.findOne({ projectId, id: detailId }).lean<Record<string, unknown> | null>();
      const merged = { ...(cur || {}), ...patch };
      const aeEmail = String(merged.assignedAe || "").toLowerCase();
      if (aeEmail && merged.sdrState !== "cancelled") {
        const clash = await aeConflict({
          companyId: proj.companyId, aeEmail, tz: String(merged.meetingTz || ""),
          start: meetingStartOf(merged), durationMin: Number(merged.durationMin) || 30,
          exclude: { projectId: String(projectId), id: String(detailId) },
        });
        if (clash) return NextResponse.json({ error: clash, conflict: true }, { status: 409 });
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "meetingDate")) {
    const my = meetingMonthYear(String(patch.meetingDate || ""), undefined, undefined);
    if (my.month) { patch.month = my.month; patch.year = my.year; }
  }
  await ClientDetail.findOneAndUpdate({ projectId, id: detailId }, { $set: patch });
  if (patch.meetingStatus === "done") {
    const row = await ClientDetail.findOne({ projectId, id: detailId })
      .select("contactEmail")
      .lean<{ contactEmail?: string } | null>();
    await dncIfMeetingHappened(String(projectId), "done", row?.contactEmail, String(actor || ""));
  }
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
