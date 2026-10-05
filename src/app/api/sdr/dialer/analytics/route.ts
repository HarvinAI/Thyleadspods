import { NextRequest, NextResponse } from "next/server";
import { dialerConfigured } from "@/lib/dialer";
import { classifyOutcome, demoSdrCalls, NOT_INTERESTED_REASONS, type SdrCallRow } from "@/lib/sdr-demo-dialer";
import { sdrDialerContext, seatCalls, feedbackFor, istDayStart } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Totals = { total: number; connected: number; unanswered: number; talkSec: number; meetings: number };

function totals(calls: SdrCallRow[], meetings: number): Totals {
  let connected = 0, unanswered = 0, talkSec = 0;
  for (const c of calls) {
    const k = classifyOutcome(c);
    if (k === "Connected") connected += 1;
    else unanswered += 1;
    talkSec += c.durationSec;
  }
  return { total: calls.length, connected, unanswered, talkSec, meetings };
}

function istDay(iso: string | null): string {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10) : "";
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const ctx = await sdrDialerContext(sp.get("actor") || "");
  if (ctx instanceof NextResponse) return ctx;
  const days = [7, 30, 90].includes(Number(sp.get("days"))) ? Number(sp.get("days")) : 30;
  const curFrom = istDayStart(-(days - 1));
  const prevFrom = istDayStart(-(2 * days - 1));
  const now = new Date();

  let all: SdrCallRow[] = [];
  let reasonRows: Array<{ reason: string; at: number; outcome: string }> = [];
  let sample = false;
  let truncated = false;

  if (!ctx.demo && dialerConfigured()) {
    const res = await seatCalls(ctx, prevFrom, now);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    all = res.calls;
    truncated = res.truncated;
    const fb = await feedbackFor(ctx.me.email, prevFrom);
    reasonRows = fb.filter((f) => f.outcome).map((f) => ({ reason: f.reason || "", at: f.at ? new Date(f.at).getTime() : 0, outcome: f.outcome || "" }));
  }
  if (ctx.demo || all.length === 0) {
    sample = !ctx.demo;
    all = demoSdrCalls().filter((c) => Date.parse(c.at || "") >= prevFrom.getTime());
    reasonRows = all.filter((c) => c.outcome).map((c) => ({ reason: c.reason, at: Date.parse(c.at || ""), outcome: c.outcome }));
  }

  const inCur = (t: number) => t >= curFrom.getTime();
  const cur = all.filter((c) => inCur(Date.parse(c.at || "")));
  const prev = all.filter((c) => !inCur(Date.parse(c.at || "")));
  const meetingsCur = reasonRows.filter((r) => r.outcome === "Meeting Booked" && inCur(r.at)).length;
  const meetingsPrev = reasonRows.filter((r) => r.outcome === "Meeting Booked" && !inCur(r.at)).length;

  const byDay = new Map<string, { date: string; total: number; connected: number; meetings: number }>();
  for (let i = 0; i < days; i++) {
    const d = istDay(new Date(curFrom.getTime() + i * 86_400_000 + 6 * 3600_000).toISOString());
    byDay.set(d, { date: d, total: 0, connected: 0, meetings: 0 });
  }
  for (const c of cur) {
    const row = byDay.get(istDay(c.at));
    if (!row) continue;
    row.total += 1;
    if (classifyOutcome(c) === "Connected") row.connected += 1;
  }
  for (const r of reasonRows) {
    if (r.outcome !== "Meeting Booked" || !inCur(r.at)) continue;
    const row = byDay.get(istDay(new Date(r.at).toISOString()));
    if (row) row.meetings += 1;
  }

  const outcomes: Record<string, number> = { Connected: 0, Unanswered: 0, Voicemail: 0, "Wrong Number": 0, Others: 0 };
  for (const c of cur) outcomes[classifyOutcome(c)] += 1;

  const reasonCounts = new Map<string, number>(NOT_INTERESTED_REASONS.map((r) => [r, 0]));
  for (const r of reasonRows) {
    if (r.outcome !== "Not Interested" || !inCur(r.at)) continue;
    const key = (NOT_INTERESTED_REASONS as readonly string[]).includes(r.reason) ? r.reason : "Other";
    reasonCounts.set(key, (reasonCounts.get(key) || 0) + 1);
  }
  const reasons = Array.from(reasonCounts.entries()).map(([reason, count]) => ({ reason, count }));

  return NextResponse.json({
    demo: ctx.demo,
    sample,
    truncated,
    days,
    range: { from: curFrom.toISOString(), to: now.toISOString() },
    current: totals(cur, meetingsCur),
    previous: totals(prev, meetingsPrev),
    series: Array.from(byDay.values()),
    outcomes,
    reasons,
    calls: cur.slice(0, 3000),
  });
}
