import { NextRequest, NextResponse } from "next/server";
import twilio from "twilio";
import { connectDB } from "@/lib/mongodb";
import TwilioCall from "@/lib/models/twilio-call";
import { callerIds, identityFor, isPhone, publicBase, readWebhook, toE164, xml } from "@/lib/thyleads/twilio";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { ok, params } = await readWebhook(req);
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  const base = publicBase(req);
  const response = new twilio.twiml.VoiceResponse();
  const from = String(params.From || "");
  const identity = from.replace(/^client:/, "");
  const requestedActor = String(params.Actor || "").toLowerCase().trim();
  const actorEmail = requestedActor && identityFor(requestedActor) === identity ? requestedActor : "";
  const rawTo = String(params.To || "").trim();
  await connectDB();

  if (rawTo.startsWith("client:")) {
    const target = rawTo.replace(/^client:/, "");
    await TwilioCall.updateOne({ callSid: params.CallSid }, {
      $setOnInsert: { callSid: params.CallSid, direction: "outbound", startedAt: new Date() },
      $set: { from: from, to: rawTo, identity, actorEmail, callerId: from, status: "initiated" },
    }, { upsert: true });
    const dial = response.dial({ answerOnBridge: true, callerId: from, timeout: 30 });
    dial.client({ statusCallback: `${base}/api/twilio/status`, statusCallbackEvent: ["initiated", "ringing", "answered", "completed"] }, target);
    return xml(response);
  }

  const to = isPhone(rawTo) ? toE164(rawTo) : "";
  if (!to) {
    response.say("That number doesn't look valid. Please check it and try again.");
    response.hangup();
    return xml(response);
  }

  const ids = await wrap("twilio:caller-ids", 60_000, () => callerIds()).catch(() => ({ numbers: [], verified: [] }));
  const allowed = [...ids.numbers.map((n) => n.phone), ...ids.verified.map((v) => v.phone)];
  const requested = toE164(String(params.CallerId || ""));
  const callerId = requested && allowed.includes(requested) ? requested : (ids.numbers[0]?.phone || ids.verified[0]?.phone || "");

  await TwilioCall.updateOne({ callSid: params.CallSid }, {
    $setOnInsert: { callSid: params.CallSid, direction: "outbound", startedAt: new Date() },
    $set: { from: callerId || from, to, identity, actorEmail, callerId, status: callerId ? "initiated" : "failed" },
  }, { upsert: true });

  if (!callerId) {
    response.say("This Twilio account has no phone number or verified caller ID yet, so calls to phones can't be placed. Add one in the Twilio setup tab.");
    response.hangup();
    return xml(response);
  }

  const dial = response.dial({
    callerId,
    answerOnBridge: true,
    timeout: 40,
    record: "record-from-answer-dual",
    recordingStatusCallback: `${base}/api/twilio/recording`,
    recordingStatusCallbackEvent: ["completed"],
  });
  dial.number({ statusCallback: `${base}/api/twilio/status`, statusCallbackEvent: ["initiated", "ringing", "answered", "completed"] }, to);
  return xml(response);
}
