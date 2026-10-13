import { NextRequest, NextResponse } from "next/server";
import twilio from "twilio";
import { connectDB } from "@/lib/mongodb";
import TwilioCall from "@/lib/models/twilio-call";
import { identityFor, publicBase, readWebhook, xml } from "@/lib/thyleads/twilio";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { ok, params } = await readWebhook(req);
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  const base = publicBase(req);
  const response = new twilio.twiml.VoiceResponse();
  const stage = req.nextUrl.searchParams.get("stage") || "";
  await connectDB();

  if (stage === "voicemail") {
    if (params.DialCallStatus === "completed") {
      response.hangup();
      return xml(response);
    }
    response.say("Sorry, nobody is available to take your call. Please leave a message after the tone.");
    response.record({ maxLength: 120, playBeep: true, recordingStatusCallback: `${base}/api/twilio/recording`, recordingStatusCallbackEvent: ["completed"] });
    response.hangup();
    return xml(response);
  }

  const last = await TwilioCall.findOne({ callerId: params.To, direction: "outbound", actorEmail: { $ne: "" } })
    .sort({ createdAt: -1 }).select("identity actorEmail").lean<{ identity?: string; actorEmail?: string } | null>();
  const fallback = (process.env.TWILIO_DEFAULT_IDENTITY || "").trim() || identityFor(SUPERADMIN_EMAIL);
  const identity = last?.identity || fallback;

  await TwilioCall.updateOne({ callSid: params.CallSid }, {
    $setOnInsert: { callSid: params.CallSid, direction: "inbound", startedAt: new Date() },
    $set: { from: params.From || "", to: params.To || "", identity, actorEmail: last?.actorEmail || "", callerId: params.To || "", status: "ringing" },
  }, { upsert: true });

  const dial = response.dial({ timeout: 25, action: `${base}/api/twilio/incoming?stage=voicemail`, method: "POST" });
  dial.client({}, identity);
  return xml(response);
}
