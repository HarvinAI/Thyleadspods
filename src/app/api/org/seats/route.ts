import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Organization from "@/lib/models/organization";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { orgUsedSeats, writeAudit } from "@/lib/org";

export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; orgId?: string; projectId?: string; seats?: number; plan?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  await connectDB();
  const actor = String(body.actor || "").toLowerCase().trim();
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = String(body.orgId || body.projectId || "").trim();
  if (!orgId) return NextResponse.json({ error: "orgId required" }, { status: 400 });

  const org = await Organization.findOne({ orgId }).lean<{ orgId: string; projectId: string; seats: number; plan: string }>();
  if (!org) return NextResponse.json({ error: "Organization not found" }, { status: 404 });

  const set: Record<string, unknown> = { updatedAt: new Date() };
  const auditMeta: Record<string, unknown> = {};

  if (body.seats != null) {
    const seats = Math.max(0, Math.min(1000, Math.floor(Number(body.seats))));
    if (!Number.isFinite(seats)) return NextResponse.json({ error: "Invalid seats" }, { status: 400 });
    set.seats = seats;
    auditMeta.seats = { from: org.seats ?? 0, to: seats };
  }
  if (typeof body.plan === "string" && body.plan.trim()) {
    set.plan = body.plan.trim();
    auditMeta.plan = { from: org.plan || "custom", to: body.plan.trim() };
  }

  if (!("seats" in set) && !("plan" in set)) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  await Organization.updateOne({ orgId }, { $set: set });
  await writeAudit({ orgId, projectId: org.projectId, actorEmail: actor, action: "seats.updated", meta: auditMeta });

  const used = await orgUsedSeats(orgId);
  const seats = ("seats" in set ? (set.seats as number) : org.seats) ?? 0;
  return NextResponse.json({ ok: true, orgId, seats, plan: ("plan" in set ? set.plan : org.plan), used, available: Math.max(0, seats - used) });
}
