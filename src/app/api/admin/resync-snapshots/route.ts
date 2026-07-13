import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return (u?.role || "") === "superadmin";
}

// Force the background worker to re-sync a project's campaign snapshots (picks up
// mapping fixes without waiting for the 20-min periodic re-sync).
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!(await isSuperadmin(String(body.actor || "")))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();
  const projectId = String(body.projectId || "").trim();
  const filter = projectId ? { projectId } : {};
  const r = await CampaignSnapshot.updateMany(filter, { $set: { requestedAt: new Date() } });
  return NextResponse.json({ ok: true, projectId: projectId || "(all)", requested: r.modifiedCount ?? r.matchedCount ?? 0 });
}
