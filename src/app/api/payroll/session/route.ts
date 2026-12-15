import { NextResponse, type NextRequest } from "next/server";
import { audit } from "@/lib/payroll/db";
import { payrollKeyReady } from "@/lib/payroll/crypto";
import { bad, payrollSession, sendCode, sessionCookie, verifyCode } from "@/lib/payroll/session";

export async function GET(req: NextRequest) {
  const s = payrollKeyReady() ? await payrollSession(req) : null;
  return NextResponse.json({ ready: payrollKeyReady(), unlocked: !!s, email: s?.email || "", expires: s?.expires || 0 });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { action?: string; email?: string; code?: string };
  if (body.action === "send") {
    const r = await sendCode(body.email);
    return r.ok ? NextResponse.json({ ok: true }) : bad(r.error, r.status);
  }
  if (body.action === "verify") {
    const r = await verifyCode(body.email, body.code);
    return r.ok ? sessionCookie(NextResponse.json({ ok: true }), r.cookie) : bad(r.error, r.status);
  }
  return bad("Unknown action");
}

export async function DELETE(req: NextRequest) {
  const s = await payrollSession(req);
  if (s) await audit({ actor: s.email, entity: "session", entityId: s.email, action: "lock", changes: [] });
  return sessionCookie(NextResponse.json({ ok: true }), null);
}
