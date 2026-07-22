import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 30;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  let body: { actor?: string; from?: string; to?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "").toLowerCase().trim();
  const from = String(body.from || "").toLowerCase().trim();
  const to = String(body.to || "").toLowerCase().trim();

  if (!from || !to || !EMAIL_RE.test(from) || !EMAIL_RE.test(to)) {
    return NextResponse.json({ error: "valid 'from' and 'to' emails required" }, { status: 400 });
  }

  await connectDB();

  let role = actor === SUPERADMIN_EMAIL ? "superadmin" : "";
  if (!role) {
    const u = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string }>();
    role = u?.role || "";
  }
  if (role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }

  const user = await UserModel.findOne({ email: from, role: "client" }).select("_id email projectId orgRole").lean<{ _id: unknown; email: string; projectId?: string; orgRole?: string }>();
  if (!user) {
    return NextResponse.json({ error: `No client login found with email '${from}'` }, { status: 404 });
  }

  if (from === to) {
    return NextResponse.json({ ok: true, changed: false, email: to });
  }

  const clash = await UserModel.findOne({ email: to, _id: { $ne: user._id } }).select("_id").lean<{ _id: unknown }>();
  if (clash) {
    return NextResponse.json({ error: `'${to}' is already in use by another account` }, { status: 409 });
  }

  await UserModel.updateOne({ _id: user._id }, { $set: { email: to } });
  if (user.projectId) {
    await Project.updateOne({ id: user.projectId, portalEmail: from }, { $set: { portalEmail: to } }).catch(() => undefined);
  }

  return NextResponse.json({ ok: true, changed: true, previous: from, email: to, projectId: user.projectId || null });
}
