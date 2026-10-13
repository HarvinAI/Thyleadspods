import { NextRequest, NextResponse } from "next/server";
import { loadCompanyTargets } from "@/lib/enterprise/member-targets";
import { connectDB } from "@/lib/mongodb";
import Opportunity, { type OppStage } from "@/lib/models/opportunity";
import UserModel from "@/lib/models/user";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { loadAeMeetings } from "@/lib/enterprise/ae-meetings";
import { OPEN_STAGES, STAGE_LABEL, shapeOpp, type OppView } from "@/lib/enterprise/ae-opportunities";

export const dynamic = "force-dynamic";

const DAY = 86_400_000;

function quarterRange(year: number, q: number): { start: number; end: number } {
  return { start: new Date(year, (q - 1) * 3, 1).getTime(), end: new Date(year, q * 3, 1).getTime() };
}

function pct(cur: number, prev: number): number {
  if (prev > 0) return Math.round(((cur - prev) / prev) * 100);
  return cur > 0 ? 100 : 0;
}

const isOpen = (o: OppView) => OPEN_STAGES.includes(o.stage);

function windowStats(opps: OppView[], start: number, end: number) {
  const inR = (t: number) => t >= start && t < end;
  const won = opps.filter((o) => o.stage === "closed_won" && inR(o.closedAt));
  const lost = opps.filter((o) => o.stage === "closed_lost" && inR(o.closedAt));
  const revenue = won.reduce((s, o) => s + o.amount, 0);
  const winRate = won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : 0;
  const avgDeal = won.length ? Math.round(revenue / won.length) : 0;
  const cycles = won.map((o) => (o.closedAt - o.createdAt) / DAY).filter((d) => d >= 0);
  const cycle = cycles.length ? Math.round(cycles.reduce((s, d) => s + d, 0) / cycles.length) : 0;
  const created = opps.filter((o) => inR(o.createdAt));
  return { won, lost, revenue, winRate, avgDeal, cycle, created };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await aeIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  await connectDB();

  const now = new Date();
  const year = Number(sp.get("year")) || now.getFullYear();
  const q = Math.min(4, Math.max(1, Number(sp.get("q")) || Math.floor(now.getMonth() / 3) + 1));
  const { start, end } = quarterRange(year, q);
  const prev = q === 1 ? quarterRange(year - 1, 4) : quarterRange(year, q - 1);
  const stageF = (sp.get("stage") || "").trim();
  const sourceF = (sp.get("source") || "").trim();
  const typeF = (sp.get("accountType") || "").trim();

  const [rows, user, meetings] = await Promise.all([
    Opportunity.find({ companyId: me.companyId, ownerEmail: me.email }).lean<Array<Record<string, unknown>>>(),
    UserModel.findOne({ email: me.email }).select("aeQuota").lean<{ aeQuota?: number } | null>(),
    loadAeMeetings(me),
  ]);
  const all = rows.map(shapeOpp);
  const firstWin = new Map<string, number>();
  for (const o of all) {
    if (o.stage !== "closed_won" || !o.domain) continue;
    const t = o.closedAt || o.createdAt;
    if (!firstWin.has(o.domain) || t < (firstWin.get(o.domain) || 0)) firstWin.set(o.domain, t);
  }
  const accountType = (o: OppView) => (o.domain && firstWin.has(o.domain) && (firstWin.get(o.domain) || 0) < o.createdAt ? "existing" : "new");
  const sources = Array.from(new Set(all.map((o) => o.source).filter(Boolean))).sort();
  const opps = all.filter((o) => (!sourceF || o.source === sourceF) && (!typeF || accountType(o) === typeF) && (!stageF || o.stage === stageF));

  const cur = windowStats(opps, start, end);
  const last = windowStats(opps, prev.start, prev.end);
  const open = opps.filter(isOpen);
  const openValue = open.reduce((s, o) => s + o.amount, 0);
  const qMonths = [0, 1, 2].map((i) => `${year}-${String((q - 1) * 3 + i + 1).padStart(2, "0")}`);
  const monthTargets = (await loadCompanyTargets(me.companyId, qMonths)).get(me.email.toLowerCase());
  const monthQuota = qMonths.reduce((s, m) => s + (monthTargets?.get(m)?.revenue || 0), 0);
  const quotaFromTargets = monthQuota > 0;
  const quota = quotaFromTargets ? monthQuota : Number(user?.aeQuota) || 0;
  const remaining = Math.max(0, quota - cur.revenue);
  const coverage = quota ? Math.round((openValue / Math.max(1, remaining || quota)) * 10) / 10 : 0;

  const stageRows = ([...OPEN_STAGES, "closed_won"] as OppStage[]).map((s) => {
    const list = s === "closed_won" ? cur.won : open.filter((o) => o.stage === s);
    return { stage: s, label: STAGE_LABEL[s], count: list.length, amount: list.reduce((a, o) => a + o.amount, 0) };
  });
  const sumOf = (stages: OppStage[]) => open.filter((o) => stages.includes(o.stage)).reduce((a, o) => a + o.amount, 0);

  const months = [0, 1, 2].map((i) => {
    const ms = new Date(year, (q - 1) * 3 + i, 1).getTime();
    const me2 = new Date(year, (q - 1) * 3 + i + 1, 1).getTime();
    const w = windowStats(opps, ms, me2);
    return { label: new Date(ms).toLocaleDateString("en-US", { month: "short", year: "numeric" }), revenue: w.revenue, winRate: w.winRate, future: ms > Date.now() };
  });

  const velocity = (count: number, winRate: number, avgDeal: number, cycle: number) => (cycle > 0 ? Math.round((count * (winRate / 100) * avgDeal) / cycle) : 0);
  const velCur = velocity(open.length, cur.winRate, cur.avgDeal, cur.cycle);
  const velPrev = velocity(last.created.length, last.winRate, last.avgDeal, last.cycle);

  const today = Date.now();
  const slipped = open.filter((o) => o.closeDate && Date.parse(o.closeDate) < today - DAY);
  const stalled = open.filter((o) => today - o.lastActivityAt > 30 * DAY);
  const quiet = open.filter((o) => today - o.lastActivityAt > 14 * DAY);
  const risk = open.filter((o) => today - o.lastActivityAt > 14 * DAY || !o.contacts.some((c) => c.role === "Champion"));

  const held = (a: number, b: number) => meetings.filter((m) => m.source !== "internal" && m.status === "completed" && m.startAt >= a && m.startAt < b).length;
  const heldCur = held(start, end);
  const heldPrev = held(prev.start, prev.end);
  const fromMeetings = (list: OppView[]) => list.filter((o) => !!o.sourceMeetingKey).length;
  const m2o = heldCur ? Math.round((fromMeetings(cur.created) / heldCur) * 100) : 0;
  const m2oPrev = heldPrev ? Math.round((fromMeetings(last.created) / heldPrev) * 100) : 0;
  const o2w = cur.created.length ? Math.round((cur.created.filter((o) => o.stage === "closed_won").length / cur.created.length) * 100) : 0;
  const o2wPrev = last.created.length ? Math.round((last.created.filter((o) => o.stage === "closed_won").length / last.created.length) * 100) : 0;

  return NextResponse.json({
    range: { year, q, start, end },
    quota,
    quotaFromTargets,
    sources,
    kpis: {
      attainment: quota ? Math.round((cur.revenue / quota) * 100) : 0,
      revenue: cur.revenue, revenueDelta: pct(cur.revenue, last.revenue),
      openPipeline: openValue, openCount: open.length,
      coverage,
      winRate: cur.winRate, winRateDelta: cur.winRate - last.winRate,
      avgDeal: cur.avgDeal, avgDealDelta: pct(cur.avgDeal, last.avgDeal),
    },
    stages: stageRows,
    forecast: {
      closedWon: cur.revenue,
      commit: sumOf(["negotiation", "proposal"]),
      bestCase: sumOf(["evaluation", "solutioning"]),
      gap: remaining,
    },
    trend: months,
    efficiency: {
      cycle: cur.cycle, cycleDelta: pct(cur.cycle, last.cycle),
      velocity: velCur, velocityDelta: pct(velCur, velPrev),
    },
    health: { stalled: stalled.length, slipped: slipped.length, risk: risk.length, quiet: quiet.length },
    activity: {
      meetingsHeld: heldCur, meetingsDelta: pct(heldCur, heldPrev),
      created: cur.created.length, createdDelta: pct(cur.created.length, last.created.length),
      meetingToOpp: m2o, meetingToOppDelta: m2o - m2oPrev,
      oppToWon: o2w, oppToWonDelta: o2w - o2wPrev,
    },
  });
}

export async function PATCH(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { actor?: string; quota?: unknown };
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const quota = Math.max(0, Math.round(Number(String(b.quota ?? "").replace(/[^\d.]/g, "")) || 0));
  await connectDB();
  await UserModel.updateOne({ email: me.email, companyId: me.companyId }, { $set: { aeQuota: quota } });
  return NextResponse.json({ ok: true, quota });
}
