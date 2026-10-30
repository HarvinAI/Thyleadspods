import { NextRequest, NextResponse } from "next/server";
import { canAdministerCompany } from "@/lib/enterprise/enterprise";
import {
  billingErrorResponse, cancelSubscription, confirmPackPayment, confirmSubscriptionPayment, createPackOrder, receiptFor, saveAddress, startSubscription, summaryFor,
} from "@/lib/billing/billing";

export const dynamic = "force-dynamic";

const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);

export async function GET(req: NextRequest) {
  const head = await canAdministerCompany(req.nextUrl.searchParams.get("actor") || "");
  if (!head) return NextResponse.json({ error: "Only your workspace admin can manage billing." }, { status: 403 });
  if (req.nextUrl.searchParams.get("view") === "receipt") {
    try {
      return NextResponse.json(await receiptFor(head.companyId, req.nextUrl.searchParams.get("id") || ""));
    } catch (e) {
      const { message, status } = billingErrorResponse(e);
      return NextResponse.json({ error: message }, { status });
    }
  }
  const { default: UserModel } = await import("@/lib/models/user");
  const admin = await UserModel.findOne({ companyId: head.companyId, accountType: "enterprise", entRole: "ent_admin" }).select("name email").lean<{ name?: string; email?: string } | null>().catch(() => null);
  const payer = admin?.email ? { name: admin.name || admin.email, email: admin.email } : { name: head.name || head.email, email: head.email };
  return NextResponse.json({ ...(await summaryFor(head.companyId)), payer });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const head = await canAdministerCompany(str(body.actor));
  if (!head) return NextResponse.json({ error: "Only your workspace admin can manage billing." }, { status: 403 });
  const action = str(body.action, 40);
  try {
    if (action === "order") return NextResponse.json(await createPackOrder(head.companyId, head.email, str(body.packId)));
    if (action === "verify_order") return NextResponse.json(await confirmPackPayment(head.companyId, str(body.orderId), str(body.paymentId), str(body.signature)));
    if (action === "subscribe") return NextResponse.json(await startSubscription(head.companyId, head.email, str(body.planId)));
    if (action === "verify_subscription") return NextResponse.json(await confirmSubscriptionPayment(head.companyId, str(body.subscriptionId), str(body.paymentId), str(body.signature)));
    if (action === "cancel") return NextResponse.json(await cancelSubscription(head.companyId));
    if (action === "address") return NextResponse.json({ ok: true, address: await saveAddress(head.companyId, (body.address || {}) as Record<string, unknown>) });
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    const { message, status } = billingErrorResponse(e);
    if (status >= 500) console.error("[billing]", action, e);
    return NextResponse.json({ error: message }, { status });
  }
}
