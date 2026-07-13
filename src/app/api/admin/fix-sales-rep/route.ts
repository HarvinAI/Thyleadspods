import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import ClientDetail from "@/lib/models/client-detail";
import { salesRepForClient } from "@/lib/pipeline-leads";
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

// Recompute the sales-rep (account holder) on a project's meeting/pipeline rows
// using the current client→rep mapping, so existing meetings pick up the fix.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!(await isSuperadmin(String(body.actor || "")))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const proj = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string } | null>();
  const clientName = String(body.clientName || proj?.clientName || "").trim();
  const rep = salesRepForClient(clientName);
  const r = await ClientDetail.updateMany({ projectId }, { $set: { salesRep: rep } });
  return NextResponse.json({ ok: true, projectId, clientName, rep, updated: r.modifiedCount ?? r.matchedCount ?? 0 });
}
