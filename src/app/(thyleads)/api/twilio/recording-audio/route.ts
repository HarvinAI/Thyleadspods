import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import TwilioCall from "@/lib/models/twilio-call";
import { twilioActor } from "@/lib/thyleads/twilio-access";
import { twilioConfigured } from "@/lib/thyleads/twilio";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await twilioActor(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!twilioConfigured()) return NextResponse.json({ error: "Twilio isn't configured" }, { status: 503 });
  const sid = (sp.get("sid") || "").trim();
  if (!/^RE[0-9a-f]{32}$/i.test(sid)) return NextResponse.json({ error: "Unknown recording" }, { status: 400 });
  await connectDB();
  if (!me.admin) {
    const own = await TwilioCall.exists({ recordingSid: sid, actorEmail: me.email });
    if (!own) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const account = (process.env.TWILIO_ACCOUNT_SID || "").trim();
  const auth = Buffer.from(`${account}:${(process.env.TWILIO_AUTH_TOKEN || "").trim()}`).toString("base64");
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Recordings/${sid}.mp3`, { headers: { Authorization: `Basic ${auth}` } }).catch(() => null);
  if (!r || !r.ok || !r.body) return NextResponse.json({ error: "Recording not available yet" }, { status: 404 });
  return new Response(r.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=3600" } });
}
