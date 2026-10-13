import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import TwilioCall from "@/lib/models/twilio-call";
import { readWebhook } from "@/lib/thyleads/twilio";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { ok, params } = await readWebhook(req);
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  if (params.RecordingStatus && params.RecordingStatus !== "completed") return new NextResponse(null, { status: 204 });
  await connectDB();
  const set = {
    recordingSid: String(params.RecordingSid || ""),
    recordingUrl: String(params.RecordingUrl || ""),
    recordingDuration: Number(params.RecordingDuration || 0) || 0,
  };
  const sid = String(params.CallSid || "");
  const hit = await TwilioCall.updateOne({ callSid: sid }, { $set: set });
  if (!hit.matchedCount) await TwilioCall.updateOne({ parentCallSid: sid }, { $set: set });
  return new NextResponse(null, { status: 204 });
}
