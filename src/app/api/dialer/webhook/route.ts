import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import DialerCallState from "@/lib/models/dialer-call-state";
import { publicOrigin } from "@/lib/dialer-oauth";

export const dynamic = "force-dynamic";

function verify(method: string, url: string, rawBody: string, header: string): boolean {
  const secret = (process.env.DIALER_OAUTH_CLIENT_SECRET || "").trim();
  if (!secret || !header) return false;
  const expected = crypto.createHmac("sha256", secret).update(Buffer.from(method + url + rawBody, "utf8")).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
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
        ...(body.answer_time ? { answerTime: new Date(body.answer_time) } : {}),
        ...(completed && body.end_time ? { endTime: new Date(body.end_time) } : {}),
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
