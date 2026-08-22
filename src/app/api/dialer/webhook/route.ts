import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import DialerCallState from "@/lib/models/dialer-call-state";
import { publicOrigin } from "@/lib/dialer-oauth";

export const dynamic = "force-dynamic";

/**
 * Live call events from the calling platform.
 *
 * This is what makes the call panel honest. Polling the call log can only tell you a call
 * has *ended*; `call.status` tells you the moment it was answered, and carries
 * `answer_time` and `duration` outright — so talk time is the platform's own figure
 * rather than a stopwatch we started when it looked about right.
 *
 * The autodial engine benefits for the same reason: "Call completed" arrives as an event
 * instead of being inferred from a log that has to be re-read every few seconds.
 *
 * Verified by signature, not by obscurity. The platform signs
 * HMAC-SHA256(method + registered URL + raw body) with the app's client secret, so the
 * raw body must be read before anything parses it.
 */

function verify(method: string, url: string, rawBody: string, header: string): boolean {
  const secret = (process.env.DIALER_OAUTH_CLIENT_SECRET || "").trim();
  if (!secret || !header) return false;
  const expected = crypto.createHmac("sha256", secret).update(Buffer.from(method + url + rawBody, "utf8")).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  // Constant-time, and length-checked first because timingSafeEqual throws on a mismatch.
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

type CallStatusEvent = {
  event?: string;
  call_id?: string;
  call_creator?: string;
  candidate_number?: string;
  candidate_name?: string;
  virtual_number?: string;
  call_status?: string;
  call_type?: string;
  start_time?: string;
  answer_time?: string;
  end_time?: string;
  duration?: number;
};

export async function POST(req: NextRequest) {
  const raw = await req.text();

  // The signature is over the URL exactly as registered, which is the public one — not
  // whatever host header a proxy happened to pass through.
  const registered = (process.env.DIALER_WEBHOOK_URL || "").trim() || `${publicOrigin(req)}${req.nextUrl.pathname}`;
  const sig = req.headers.get("frejun-signature") || "";
  if (!verify("POST", registered, raw, sig)) {
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  }

  let body: CallStatusEvent;
  try { body = JSON.parse(raw) as CallStatusEvent; } catch { return NextResponse.json({ error: "Bad body" }, { status: 400 }); }
  if (body.event !== "call.status" || !body.call_id) return NextResponse.json({ ok: true, ignored: true });

  const status = String(body.call_status || "");
  const answered = /answer/i.test(status);
  const completed = /complet/i.test(status);

  await connectDB();
  await DialerCallState.updateOne(
    { callId: body.call_id },
    {
      $set: {
        callId: body.call_id,
        number: body.candidate_number || "",
        name: body.candidate_name || "",
        creator: (body.call_creator || "").toLowerCase(),
        virtualNumber: body.virtual_number || "",
        status,
        callType: body.call_type || "",
        startTime: body.start_time ? new Date(body.start_time) : null,
        // The two values the panel could never know on its own.
        ...(body.answer_time ? { answerTime: new Date(body.answer_time) } : {}),
        ...(completed && body.end_time ? { endTime: new Date(body.end_time) } : {}),
        // Sent in milliseconds here, unlike the call log's minutes. Stored as seconds so
        // one unit is used everywhere downstream.
        ...(completed && body.duration !== undefined ? { durationSeconds: Math.round(Number(body.duration) / 1000) } : {}),
        answered: answered || completed,
        completed,
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );

  return NextResponse.json({ ok: true });
}
