import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Organization from "@/lib/models/organization";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorInfo(email: string): Promise<{ role: string; projectId: string }> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return { role: "", projectId: "" };
  if (e === SUPERADMIN_EMAIL) return { role: "superadmin", projectId: "" };
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role projectId").lean<{ role?: string; projectId?: string }>();
  return { role: u?.role || "", projectId: u?.projectId || "" };
}

const isStaff = (role: string) => role === "superadmin" || role === "admin" || role === "pod";
const canRead = (info: { role: string; projectId: string }, projectId: string) =>
  isStaff(info.role) || (info.role === "client" && !!projectId && info.projectId === projectId);

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const info = await actorInfo(actor);
  if (!canRead(info, projectId)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const org = await Organization.findOne({ projectId }).select("plan seats").lean<{ plan?: string; seats?: number }>();
  return NextResponse.json({ plan: org?.plan || "custom", seats: org?.seats ?? 0, canEdit: isStaff(info.role) });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; plan?: string; seats?: number };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const info = await actorInfo(String(body.actor || ""));
  if (!isStaff(info.role)) return NextResponse.json({ error: "Forbidden — staff only" }, { status: 403 });
  await connectDB();
  const $set: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.plan === "string") $set.plan = body.plan.trim();
  if (typeof body.seats === "number" && Number.isFinite(body.seats)) $set.seats = Math.max(0, Math.round(body.seats));
  await Organization.updateOne({ projectId }, { $set, $setOnInsert: { orgId: projectId, projectId } }, { upsert: true });
  const org = await Organization.findOne({ projectId }).select("plan seats").lean<{ plan?: string; seats?: number }>();
  return NextResponse.json({ ok: true, plan: org?.plan || "custom", seats: org?.seats ?? 0 });
}
