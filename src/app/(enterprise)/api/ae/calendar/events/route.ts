import { NextRequest, NextResponse } from "next/server";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { eventsFor } from "@/lib/enterprise/ae-calendar";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await aeIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const from = Number(sp.get("from")) || Date.now() - 7 * 86_400_000;
  const to = Math.min(Number(sp.get("to")) || from + 42 * 86_400_000, from + 62 * 86_400_000);
  try {
    const events = await eventsFor(me.email, from, to);
    return NextResponse.json({ connected: events !== null, events: events || [] });
  } catch (e) {
    return NextResponse.json({ connected: true, events: [], error: e instanceof Error ? e.message : "Calendar unavailable" }, { status: 200 });
  }
}
