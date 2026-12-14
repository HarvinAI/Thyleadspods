import { NextRequest, NextResponse } from "next/server";
import { subscriptionsCol, type SubscriptionDoc } from "@/lib/subtrack/db";
import { subscriptionJSON } from "@/lib/subtrack/serialize";
import { bad, subtrackGuard } from "@/lib/subtrack/access";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  const docs = await (await subscriptionsCol()).find().sort({ createdAt: 1 }).toArray();
  return NextResponse.json({ subscriptions: docs.map(subscriptionJSON), now: new Date().toISOString() });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const denied = await subtrackGuard(body.actor);
  if (denied) return denied;
  const name = String(body.name || "").trim();
  const billingDay = Number(body.billingDay);
  if (!name || !Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) return bad("A name and a billing day between 1 and 31 are required.");
  const now = new Date();
  const doc: SubscriptionDoc = {
    name, vendor: String(body.vendor || name).trim(), account: body.account ? String(body.account).trim() : null, amount: Number(body.amount) || 0,
    currency: body.currency === "INR" ? "INR" : "USD", cycle: body.cycle === "yearly" ? "yearly" : "monthly", billingDay, status: "active",
    notes: body.notes ? String(body.notes) : null, lastNotified: null, paidUntil: null, createdAt: now, updatedAt: now,
  };
  const res = await (await subscriptionsCol()).insertOne(doc);
  return NextResponse.json(subscriptionJSON({ ...doc, _id: res.insertedId }), { status: 201 });
}
