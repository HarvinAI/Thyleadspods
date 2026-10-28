import { NextRequest, NextResponse } from "next/server";
import { validWebhookSignature } from "@/lib/billing/razorpay";
import { handleWebhook } from "@/lib/billing/billing";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!validWebhookSignature(raw, req.headers.get("x-razorpay-signature") || "")) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  try {
    const out = await handleWebhook(req.headers.get("x-razorpay-event-id") || "", body);
    return NextResponse.json({ ok: true, ...out });
  } catch (e) {
    console.error("[billing webhook]", e);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
