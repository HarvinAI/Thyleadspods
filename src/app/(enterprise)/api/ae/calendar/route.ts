import { NextRequest, NextResponse } from "next/server";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { calendarConfigured, connectUrl, connectionFor, disconnect } from "@/lib/enterprise/ae-calendar";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await aeIdentity(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const conn = await connectionFor(me.email);
  return NextResponse.json({
    configured: calendarConfigured(),
    connected: !!conn,
    account: conn?.account || "",
    connectedAt: conn?.connectedAt || 0,
    viaImpersonation: me.viaImpersonation,
  });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { actor?: string; action?: string; ret?: string };
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  if (b.action === "disconnect") {
    await disconnect(me.email);
    return NextResponse.json({ ok: true });
  }
  if (b.action === "connect") {
    if (!calendarConfigured()) return NextResponse.json({ error: "Google Calendar isn't set up on this server yet." }, { status: 503 });
    return NextResponse.json({ url: connectUrl(me.email, String(b.ret || "/ae")) });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
