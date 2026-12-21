import { NextRequest, NextResponse } from "next/server";
import { createKey, keyOwner, listKeys, revokeKey, sendKeyCode } from "@/lib/mcp/keys";

export const dynamic = "force-dynamic";

const denied = () => NextResponse.json({ error: "Only a signed-in Harvin user can manage their own API keys." }, { status: 403 });

export async function GET(req: NextRequest) {
  const me = await keyOwner(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return denied();
  return NextResponse.json({ keys: await listKeys(me) });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await keyOwner(String(body.actor || ""));
  if (!me) return denied();
  if (body.action === "revoke") {
    return (await revokeKey(me, String(body.id || ""))) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "That key was not found." }, { status: 404 });
  }
  if (body.action === "sendCode") {
    const s = await sendKeyCode(me);
    return s.ok ? NextResponse.json({ ok: true, to: me.email }) : NextResponse.json({ error: s.error }, { status: 429 });
  }
  const r = await createKey(me, String(body.name || ""), String(body.code || ""));
  return r.ok ? NextResponse.json({ key: r.key, row: r.row }) : NextResponse.json({ error: r.error }, { status: 400 });
}
