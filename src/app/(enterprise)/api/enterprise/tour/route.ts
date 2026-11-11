import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { enterpriseActor } from "@/lib/enterprise/enterprise";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await enterpriseActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (me.impersonating) return NextResponse.json({ done: true, completedAt: null, viaImpersonation: true });
  await connectDB();
  const u = await UserModel.findOne({ email: me.email.toLowerCase() }).select("tourCompletedAt").lean<{ tourCompletedAt?: Date | null } | null>();
  const at = u?.tourCompletedAt ? new Date(u.tourCompletedAt).toISOString() : null;
  return NextResponse.json({ done: !!at, completedAt: at });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { actor?: unknown };
  const me = await enterpriseActor(String(body.actor || ""));
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (me.impersonating) return NextResponse.json({ ok: true, skipped: true });
  await connectDB();
  const now = new Date();
  await UserModel.updateOne({ email: me.email.toLowerCase() }, { $set: { tourCompletedAt: now } });
  return NextResponse.json({ ok: true, completedAt: now.toISOString() });
}
