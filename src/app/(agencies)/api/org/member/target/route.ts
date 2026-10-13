import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { resolveOrgForActor, writeAudit } from "@/lib/agencies/org";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { actor?: string; orgId?: string; email?: string; target?: number };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  await connectDB();
  const actor = String(body.actor || "").toLowerCase().trim();
  const ctx = await resolveOrgForActor(actor, body.orgId);
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const email = String(body.email || "").toLowerCase().trim();
  const target = Math.max(0, Math.min(100000, Math.floor(Number(body.target))));
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });
  if (!Number.isFinite(target)) return NextResponse.json({ error: "Invalid target" }, { status: 400 });

  const res = await UserModel.updateOne({ email, orgId: ctx.orgId, orgRole: "member" }, { $set: { memberTarget: target } });
  if (res.matchedCount === 0) return NextResponse.json({ error: "Member not found in this organization" }, { status: 404 });

  await writeAudit({ orgId: ctx.orgId, projectId: ctx.projectId, actorEmail: actor, action: "member.target", targetEmail: email, meta: { target } });

  return NextResponse.json({ ok: true, email, target });
}
