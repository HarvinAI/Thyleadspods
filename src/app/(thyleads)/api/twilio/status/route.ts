import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import TwilioCall from "@/lib/models/twilio-call";
import { readWebhook } from "@/lib/thyleads/twilio";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { ok, params } = await readWebhook(req);
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  await connectDB();
  const status = String(params.CallStatus || params.DialCallStatus || "");
  const duration = Number(params.CallDuration || params.DialCallDuration || 0) || 0;
  const set: Record<string, unknown> = {};
  if (status) set.status = status;
  if (duration) set.duration = duration;
  if (status === "in-progress" || status === "answered") set.answeredAt = new Date();
  if (["completed", "busy", "failed", "no-answer", "canceled"].includes(status)) set.endedAt = new Date();
  const parent = String(params.ParentCallSid || "");
  if (parent) {
    await TwilioCall.updateOne({ callSid: parent }, { $set: set });
  } else if (params.CallSid) {
    await TwilioCall.updateOne({ callSid: params.CallSid }, {
      $setOnInsert: { callSid: params.CallSid, direction: params.Direction === "inbound" ? "inbound" : "outbound", from: params.From || "", to: params.To || "", startedAt: new Date() },
      $set: set,
    }, { upsert: true });
  }
  return new NextResponse(null, { status: 204 });
}
