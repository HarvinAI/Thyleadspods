import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { getSyncState, syncMasterInbox } from "@/lib/inbox-sync";

export async function GET() {
  const state = await getSyncState();
  return NextResponse.json({ sync: { lastSyncedAt: state.lastSyncedAt, syncingAt: state.syncingAt } });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const projectId = String(body.projectId || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string } | null>();
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }
  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({ error: "SMARTLEAD_API_KEY missing on server" }, { status: 503 });
  }

  void syncMasterInbox({ refreshExisting: true });
  const state = await getSyncState();
  return NextResponse.json({ ok: true, queued: true, sync: { lastSyncedAt: state.lastSyncedAt, syncingAt: state.syncingAt } });
}
