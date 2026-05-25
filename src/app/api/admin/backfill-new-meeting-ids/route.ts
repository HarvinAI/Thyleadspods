import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import Project from "@/lib/models/project";
import Remark from "@/lib/models/remark";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { meetingIdPrefix } from "@/lib/client-data";
import { resetDemoCounter } from "@/lib/meeting-id";

export const maxDuration = 300;

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type DetailRow = {
  _id: unknown;
  id: string;
  projectId: string;
  meetingId?: string;
  clientName?: string;
  companyName?: string;
  createdAt?: Date;
  meetingDate?: string;
};

export async function POST(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";
  const onlyOld = req.nextUrl.searchParams.get("onlyOld") === "1";
  const startedAt = Date.now();

  await connectDB();
  const projects = await Project.find({}).select("id clientName").lean<{ id: string; clientName?: string }[]>();
  const clientNameByProject = new Map<string, string>();
  for (const p of projects) clientNameByProject.set(p.id, p.clientName || "");

  const filter: Record<string, unknown> = onlyOld
    ? { $or: [{ meetingId: { $in: [null, ""] } }, { meetingId: { $not: /-D\d+$/ } }] }
    : {};

  const rows = await ClientDetail
    .find(filter)
    .select("id projectId meetingId clientName companyName createdAt meetingDate")
    .sort({ createdAt: 1, meetingDate: 1, _id: 1 })
    .lean<DetailRow[]>();

  let reassigned = 0;
  let remarksUpdated = 0;
  let skipped = 0;
  let seq = 0;
  const samples: Array<{ projectId: string; oldId: string; newId: string; clientName: string }> = [];

  for (const r of rows) {
    seq++;
    const clientName = clientNameByProject.get(r.projectId) || r.clientName || "";
    const prefix = meetingIdPrefix(clientName);
    const newId = `${prefix}-D${seq}`;
    const oldId = (r.meetingId || "").trim();

    if (oldId === newId) {
      skipped++;
      continue;
    }

    if (samples.length < 50) {
      samples.push({ projectId: r.projectId, oldId: oldId || "<empty>", newId, clientName });
    }

    if (dryRun) {
      reassigned++;
      continue;
    }

    await ClientDetail.updateOne({ _id: r._id }, { $set: { meetingId: newId } });
    reassigned++;

    if (oldId) {
      const remarkRes = await Remark.updateMany(
        { projectId: r.projectId, meetingId: oldId },
        { $set: { meetingId: newId } },
      );
      remarksUpdated += remarkRes.modifiedCount || 0;
    }
  }

  if (!dryRun) {
    await resetDemoCounter(seq);
  }

  return NextResponse.json({
    ok: true,
    dryRun,
    onlyOld,
    totalScanned: rows.length,
    reassigned,
    skipped,
    remarksUpdated,
    counterSetTo: seq,
    elapsedMs: Date.now() - startedAt,
    samples,
  });
}

export async function GET(req: NextRequest) {
  return POST(req);
}
