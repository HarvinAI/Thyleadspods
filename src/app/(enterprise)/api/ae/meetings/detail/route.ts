import { NextRequest, NextResponse } from "next/server";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { isLlmLive } from "@/lib/onboarding/llm";
import { aiCacheOf, buildMeetingContext } from "./context";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await aeIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const key = String(sp.get("key") || "").slice(0, 400);
  if (!key) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
  const ctx = await buildMeetingContext(me, key);
  if (!ctx) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
  const { raw, ...rest } = ctx;
  const eventNotes = ctx.meeting.source === "sdr" ? "" : String(raw.notes || "");
  return NextResponse.json({ ...rest, eventNotes, ai: aiCacheOf(ctx), aiLive: isLlmLive() });
}
