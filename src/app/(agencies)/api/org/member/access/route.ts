import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { resolveOrgForActor, writeAudit } from "@/lib/agencies/org";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { actor?: string; orgId?: string; email?: string; access?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  await connectDB();
  const actor = String(body.actor || "").toLowerCase().trim();
  const ctx = await resolveOrgForActor(actor, body.orgId);
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const email = String(body.email || "").toLowerCase().trim();
  const access = body.access === "write" ? "write" : "read";
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  const member = await UserModel.findOne({ email, orgId: ctx.orgId, orgRole: "member" }).select("_id").lean<{ _id: unknown }>();
  if (!member) return NextResponse.json({ error: "Member not found in this organization" }, { status: 404 });

  await UserModel.updateOne({ email, orgId: ctx.orgId, orgRole: "member" }, { $set: { [`clientAccess.${ctx.projectId}`]: access } });
  await writeAudit({ orgId: ctx.orgId, projectId: ctx.projectId, actorEmail: actor, action: "member.access", targetEmail: email, meta: { access } });

  return NextResponse.json({ ok: true, email, access });
}
