import { NextRequest, NextResponse } from "next/server";
import { twilioActor } from "@/lib/thyleads/twilio-access";
import { accessToken, twilioConfigured } from "@/lib/thyleads/twilio";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await twilioActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "You don't have access to Twilio calling." }, { status: 403 });
  if (!twilioConfigured()) return NextResponse.json({ configured: false, error: "Twilio isn't configured on the server yet." });
  const { token, identity } = accessToken(me.email);
  return NextResponse.json({ configured: true, token, identity, ttlSeconds: 3600 });
}
