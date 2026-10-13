import { NextRequest, NextResponse } from "next/server";
import { twilioActor } from "@/lib/thyleads/twilio-access";
import { callerIds, publicBase, toE164, twilioAppSid, twilioClient, twilioConfigured } from "@/lib/thyleads/twilio";
import { invalidateCached } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

function twilioError(e: unknown): string {
  const err = e as { message?: string; code?: number };
  return err?.message ? `${err.message}${err.code ? ` (code ${err.code})` : ""}` : "Twilio rejected the request";
}

export async function GET(req: NextRequest) {
  const me = await twilioActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "You don't have access to Twilio calling." }, { status: 403 });
  if (!twilioConfigured()) return NextResponse.json({ configured: false, admin: me.admin });
  const c = twilioClient();
  const sid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
  const [account, balance, ids, app] = await Promise.all([
    c.api.v2010.accounts(sid).fetch().catch(() => null),
    c.api.v2010.accounts(sid).balance.fetch().catch(() => null),
    callerIds().catch(() => ({ numbers: [], verified: [] })),
    c.applications(twilioAppSid()).fetch().catch(() => null),
  ]);
  const base = publicBase(req);
  return NextResponse.json({
    configured: true,
    admin: me.admin,
    account: account ? { name: account.friendlyName, type: account.type, status: account.status } : null,
    balance: balance ? { amount: Number(balance.balance), currency: balance.currency } : null,
    numbers: ids.numbers.map((n) => ({ ...n, incomingReady: n.voiceUrl.endsWith("/api/twilio/incoming") })),
    verifiedCallerIds: ids.verified,
    app: app ? { sid: app.sid, name: app.friendlyName, voiceUrl: app.voiceUrl, healthy: app.voiceUrl === `${base}/api/twilio/voice` || app.voiceUrl.endsWith("/api/twilio/voice") } : null,
  });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { actor?: string; action?: string; phone?: string; friendlyName?: string; sid?: string };
  const me = await twilioActor(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "You don't have access to Twilio calling." }, { status: 403 });
  if (!me.admin) return NextResponse.json({ error: "Only admins can change the Twilio setup." }, { status: 403 });
  if (!twilioConfigured()) return NextResponse.json({ error: "Twilio isn't configured on the server yet." }, { status: 503 });
  const c = twilioClient();
  try {
    if (b.action === "verify") {
      const phone = toE164(String(b.phone || ""));
      if (!phone) return NextResponse.json({ error: "Enter the number with its country code, e.g. +91 98765 43210" }, { status: 400 });
      const v = await c.validationRequests.create({ phoneNumber: phone, friendlyName: String(b.friendlyName || phone).slice(0, 60) });
      invalidateCached("twilio:caller-ids");
      return NextResponse.json({ ok: true, phone, validationCode: v.validationCode });
    }
    if (b.action === "connect-number") {
      const sid = String(b.sid || "");
      if (!/^PN[0-9a-f]{32}$/i.test(sid)) return NextResponse.json({ error: "Unknown number" }, { status: 400 });
      const base = publicBase(req);
      await c.incomingPhoneNumbers(sid).update({ voiceUrl: `${base}/api/twilio/incoming`, voiceMethod: "POST", statusCallback: `${base}/api/twilio/status`, statusCallbackMethod: "POST" });
      invalidateCached("twilio:caller-ids");
      return NextResponse.json({ ok: true });
    }
    if (b.action === "refresh") {
      invalidateCached("twilio:caller-ids");
      return NextResponse.json({ ok: true });
    }
  } catch (e) {
    return NextResponse.json({ error: twilioError(e) }, { status: 400 });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
