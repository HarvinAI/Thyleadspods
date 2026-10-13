import { NextRequest, NextResponse } from "next/server";
import { sdrDialerContext, seatCalls, istDayStart } from "../shared";
import { demoSdrCalls } from "@/lib/enterprise/sdr-demo-dialer";
import { dialerConfigured } from "@/lib/dialer";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const ctx = await sdrDialerContext(sp.get("actor") || "");
  if (ctx instanceof NextResponse) return ctx;
  const days = Math.min(30, Math.max(1, Number(sp.get("days")) || 7));
  const from = istDayStart(-(days - 1));
  const to = new Date();

  if (ctx.demo) {
    const calls = demoSdrCalls().filter((c) => Date.parse(c.at || "") >= from.getTime());
    return NextResponse.json({ configured: true, demo: true, seat: ctx.seat, calls });
  }
  if (!dialerConfigured()) return NextResponse.json({ configured: false, demo: false, seat: ctx.seat, calls: [] });
  const res = await seatCalls(ctx, from, to);
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, seat: ctx.seat, calls: [] }, { status: res.status });
  return NextResponse.json({ configured: true, demo: false, seat: ctx.seat, calls: res.calls, truncated: res.truncated });
}
