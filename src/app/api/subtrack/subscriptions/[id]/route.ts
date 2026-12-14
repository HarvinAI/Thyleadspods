import { NextRequest, NextResponse } from "next/server";
import { invoicesCol, subscriptionsCol } from "@/lib/subtrack/db";
import { subscriptionJSON } from "@/lib/subtrack/serialize";
import { bad, oid, subtrackGuard } from "@/lib/subtrack/access";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await req.json().catch(() => ({}));
  const denied = await subtrackGuard(body.actor);
  if (denied) return denied;
  const _id = oid((await params).id);
  if (!_id) return bad("Invalid id");
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (body.name !== undefined) set.name = String(body.name).trim();
  if (body.vendor !== undefined) set.vendor = String(body.vendor).trim();
  if (body.account !== undefined) set.account = body.account ? String(body.account).trim() : null;
  if (body.amount !== undefined) set.amount = Number(body.amount) || 0;
  if (body.currency !== undefined) set.currency = body.currency === "INR" ? "INR" : "USD";
  if (body.cycle !== undefined) set.cycle = body.cycle === "yearly" ? "yearly" : "monthly";
  if (body.billingDay !== undefined) {
    const d = Number(body.billingDay);
    if (Number.isInteger(d) && d >= 1 && d <= 31) set.billingDay = d;
  }
  if (body.notes !== undefined) set.notes = body.notes ? String(body.notes) : null;
  if (body.paidUntil !== undefined) set.paidUntil = body.paidUntil ? String(body.paidUntil) : null;
  const doc = await (await subscriptionsCol()).findOneAndUpdate({ _id }, { $set: set }, { returnDocument: "after" });
  if (!doc) return bad("Not found", 404);
  return NextResponse.json(subscriptionJSON(doc));
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  const _id = oid((await params).id);
  if (!_id) return bad("Invalid id");
  const res = await (await subscriptionsCol()).deleteOne({ _id });
  if (!res.deletedCount) return bad("Not found", 404);
  await (await invoicesCol()).updateMany({ subscriptionId: _id }, { $set: { subscriptionId: null } });
  return NextResponse.json({ ok: true });
}
