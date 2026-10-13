import { NextRequest, NextResponse } from "next/server";
import { isDemoCompanyId } from "@/lib/enterprise/demo-company";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { loadCompanyTargets, meetingsLookup } from "@/lib/enterprise/member-targets";
import Project from "@/lib/models/project";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ClientDetail from "@/lib/models/client-detail";
import InboxThread from "@/lib/models/inbox-thread";
import DialerCallOwner from "@/lib/models/dialer-call-owner";
import DialerCallState from "@/lib/models/dialer-call-state";
import HeyReachLink from "@/lib/models/heyreach-link";
import HeyReachEvent from "@/lib/models/heyreach-event";
import Template from "@/lib/models/template";
import { dayKey, dayKeyToDate, shiftDay } from "@/lib/day-key";
import {
  DEFAULT_PRESET, LOST_STATUSES, daysOf, formatInrCompact, previousRange, proratedTarget, proratedTargetByMonth, resolveRange, sanitizeRange,
  type DateRange, type RangePreset,
} from "@/lib/enterprise/command-center";
import {
  DEMO_CAMPAIGNS, DEMO_CHANNEL, DEMO_HEATMAP, DEMO_INSIGHTS, DEMO_KPIS, DEMO_PERSONA, DEMO_TEMPLATES, MONTHLY_TARGETS, PERSONAS,
  demoTrend, type PerfInsight, type PerfKpi, type PerfKpiKey, type PerfPayload,
} from "@/lib/enterprise/sdr-demo-performance";

export const dynamic = "force-dynamic";

type Snap = { localId?: string; smartleadCampaignId?: number; projectId?: string; dailyReach?: unknown; analytics?: Record<string, unknown> | null; uniqueReplies?: number };
type Camp = { id: string; name?: string; projectId?: string; smartleadCampaignId?: number | null; archived?: boolean };
type Meeting = { projectId: string; id: string; meetingDate?: string; meetingStatus?: string; contractAmount?: number; contactTitle?: string; contactEmail?: string };
type Thread = { campaignId?: number; leadTitle?: string; leadEmail?: string; lastReplyAt?: Date | null };

function inRange(key: string, r: DateRange): boolean {
  return !!key && key >= r.from && key <= r.to;
}

function personaOf(title: string): string {
  const t = String(title || "").toLowerCase();
  if (!t) return "Others";
  if (/founder|\bceo\b|chief executive|\bowner\b|managing director|\bpresident\b/.test(t)) return "Founder / CEO";
  if (/growth/.test(t)) return "Head of Growth";
  if (/sales|revenue|business development|\bcro\b|\bbd\b/.test(t)) return "VP Sales";
  if (/marketing|\bcmo\b|brand|demand gen/.test(t)) return "Marketing Head";
  if (/procure|purchas|sourcing|supply chain|vendor/.test(t)) return "Procurement Head";
  if (/operations|\bcoo\b|\bops\b/.test(t)) return "Operations Head";
  if (/\bcto\b|chief technology|engineering|technology|\bit\b/.test(t)) return "CTO";
  return "Others";
}

function hourLabel(h: number): string {
  const x = ((h % 24) + 24) % 24;
  return `${x % 12 === 0 ? 12 : x % 12} ${x >= 12 ? "PM" : "AM"}`;
}

function pctChange(now: number, prev: number): number {
  if (prev <= 0) return now > 0 ? 100 : 0;
  return Math.round(((now - prev) / prev) * 100);
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });

  const custom = sanitizeRange(sp.get("from") || "", sp.get("to") || "");
  const preset = (sp.get("preset") || DEFAULT_PRESET) as RangePreset;
  const range: DateRange = custom || resolveRange(preset === "custom" ? DEFAULT_PRESET : preset);
  const prev = previousRange(range);
  const trendN = [7, 14, 30, 90].includes(Number(sp.get("trend"))) ? Number(sp.get("trend")) : 30;
  const trendRange: DateRange = { from: shiftDay(range.to, -(trendN - 1)), to: range.to };
  const trendDays = daysOf(trendRange);
  const projectIds = me.projectIds;
  const demoCo = isDemoCompanyId(me.companyId);

  await connectDB();
  const [projects, campaigns, snapshots, meetings, heyLinks, templates] = projectIds.length
    ? await Promise.all([
      Project.find({ id: { $in: projectIds } }).select("id monthlyTargetInternal").lean<Array<{ id: string; monthlyTargetInternal?: number }>>(),
      ClientCampaign.find({ projectId: { $in: projectIds } }).select("id name projectId smartleadCampaignId archived").limit(1000).lean<Camp[]>(),
      CampaignSnapshot.find({ projectId: { $in: projectIds } }).select("localId smartleadCampaignId projectId dailyReach analytics uniqueReplies").limit(1000).lean<Snap[]>(),
      ClientDetail.find({ projectId: { $in: projectIds } }).select("projectId id meetingDate meetingStatus contractAmount contactTitle contactEmail").limit(10000).lean<Meeting[]>(),
      HeyReachLink.find({ projectId: { $in: projectIds } }).select("campaignIds").lean<Array<{ campaignIds?: number[] }>>(),
      Template.find({ projectId: { $in: projectIds }, "linkedCampaignIds.0": { $exists: true } }).select("id name linkedCampaignIds").limit(500).lean<Array<{ id: string; name: string; linkedCampaignIds?: number[] }>>(),
    ])
    : [[], [], [], [], [], []] as [Array<{ id: string; monthlyTargetInternal?: number }>, Camp[], Snap[], Meeting[], Array<{ campaignIds?: number[] }>, Array<{ id: string; name: string; linkedCampaignIds?: number[] }>];

  const slIds = campaigns.map((c) => Number(c.smartleadCampaignId)).filter((n) => Number.isFinite(n) && n > 0);
  const heyIds = Array.from(new Set(heyLinks.flatMap((l) => (l.campaignIds || []).map(String)))).filter(Boolean);
  const windowFrom = [prev.from, trendRange.from].sort()[0];
  const windowStart = dayKeyToDate(windowFrom);
  const windowEnd = new Date(dayKeyToDate(range.to).getTime() + 86_400_000 - 1);
  const ninety = new Date(Date.now() - 90 * 86_400_000);
  const threadFrom = windowStart < ninety ? windowStart : ninety;

  const [callOwners, anyCall, heyEvents, threads] = await Promise.all([
    DialerCallOwner.find({ memberEmail: me.email, at: { $gte: windowStart, $lte: windowEnd } }).select("callId at").limit(20000).lean<Array<{ callId?: string; at?: Date }>>(),
    DialerCallOwner.exists({ memberEmail: me.email }),
    heyIds.length
      ? HeyReachEvent.find({ campaignId: { $in: heyIds }, receivedAt: { $gte: windowStart, $lte: windowEnd } }).select("eventType receivedAt").limit(20000).lean<Array<{ eventType?: string; receivedAt?: Date }>>()
      : Promise.resolve([] as Array<{ eventType?: string; receivedAt?: Date }>),
    slIds.length
      ? InboxThread.find({ campaignId: { $in: slIds }, lastReplyAt: { $gte: threadFrom } }).select("campaignId leadTitle leadEmail lastReplyAt").limit(20000).lean<Thread[]>()
      : Promise.resolve([] as Thread[]),
  ]);

  const callIdsInRange = callOwners.filter((c) => c.at && inRange(dayKey(new Date(c.at).toISOString()), range)).map((c) => String(c.callId || "")).filter(Boolean);
  const connected = callIdsInRange.length
    ? await DialerCallState.countDocuments({ callId: { $in: callIdsInRange }, answered: true })
    : 0;

  const campBySl = new Map(campaigns.filter((c) => c.smartleadCampaignId).map((c) => [Number(c.smartleadCampaignId), c]));
  const campByLocal = new Map(campaigns.map((c) => [c.id, c]));
  const sentByDay = new Map<string, number>();
  const repliedByDay = new Map<string, number>();
  const perCampaign = new Map<string, { sent: number; replied: number }>();
  let emailsNow = 0, emailsPrev = 0, repliesNow = 0, repliesPrev = 0;
  let reachSeen = false;
  for (const s of snapshots) {
    if (!Array.isArray(s.dailyReach)) continue;
    const id = String(s.localId || "");
    const row = perCampaign.get(id) || { sent: 0, replied: 0 };
    for (const raw of s.dailyReach as Array<Record<string, unknown>>) {
      const k = dayKey(String(raw?.date || ""));
      if (!k) continue;
      reachSeen = true;
      const sent = Number(raw?.sent) || 0;
      const rep = Number(raw?.replied) || 0;
      if (inRange(k, range)) { emailsNow += sent; repliesNow += rep; row.sent += sent; row.replied += rep; }
      if (inRange(k, prev)) { emailsPrev += sent; repliesPrev += rep; }
      if (inRange(k, trendRange)) {
        sentByDay.set(k, (sentByDay.get(k) || 0) + sent);
        repliedByDay.set(k, (repliedByDay.get(k) || 0) + rep);
      }
    }
    perCampaign.set(id, row);
  }

  const callsByDay = new Map<string, number>();
  let callsNow = 0, callsPrev = 0;
  for (const c of callOwners) {
    if (!c.at) continue;
    const k = dayKey(new Date(c.at).toISOString());
    if (inRange(k, range)) callsNow += 1;
    if (inRange(k, prev)) callsPrev += 1;
    if (inRange(k, trendRange)) callsByDay.set(k, (callsByDay.get(k) || 0) + 1);
  }

  const liByDay = new Map<string, number>();
  let liNow = 0, liPrev = 0, liReplies = 0;
  for (const e of heyEvents) {
    if (!e.receivedAt) continue;
    const k = dayKey(new Date(e.receivedAt).toISOString());
    const isReply = /repl|message_received|received/i.test(String(e.eventType || ""));
    if (inRange(k, range)) { liNow += 1; if (isReply) liReplies += 1; }
    if (inRange(k, prev)) liPrev += 1;
    if (inRange(k, trendRange)) liByDay.set(k, (liByDay.get(k) || 0) + 1);
  }

  const emailToCampaign = new Map<string, string>();
  for (const t of threads) {
    const em = String(t.leadEmail || "").toLowerCase();
    const camp = campBySl.get(Number(t.campaignId));
    if (em && camp && !emailToCampaign.has(em)) emailToCampaign.set(em, camp.id);
  }

  const meetByDay = new Map<string, number>();
  let meetNow = 0, meetPrev = 0, pipeNow = 0, pipePrev = 0;
  const campMeet = new Map<string, { meetings: number; pipeline: number }>();
  const personaMeet = new Map<string, number>();
  for (const m of meetings) {
    const status = String(m.meetingStatus || "");
    if (status === "pipeline") continue;
    const k = dayKey(m.meetingDate);
    const amount = LOST_STATUSES.has(status) ? 0 : Number(m.contractAmount) || 0;
    if (inRange(k, range)) {
      meetNow += 1; pipeNow += amount;
      const p = personaOf(String(m.contactTitle || ""));
      personaMeet.set(p, (personaMeet.get(p) || 0) + 1);
      const cid = emailToCampaign.get(String(m.contactEmail || "").toLowerCase());
      if (cid) {
        const row = campMeet.get(cid) || { meetings: 0, pipeline: 0 };
        row.meetings += 1; row.pipeline += amount;
        campMeet.set(cid, row);
      }
    }
    if (inRange(k, prev)) { meetPrev += 1; pipePrev += amount; }
    if (inRange(k, trendRange)) meetByDay.set(k, (meetByDay.get(k) || 0) + 1);
  }

  const live = {
    emails: reachSeen || !demoCo,
    replies: reachSeen || !demoCo,
    calls: !!anyCall || !demoCo,
    linkedin: heyIds.length > 0 || !demoCo,
    meetings: meetings.length > 0 || !demoCo,
    pipeline: meetings.length > 0 || !demoCo,
  };
  const monthlyMeetTarget = projects.reduce((s, p) => s + (Number(p.monthlyTargetInternal) || 0), 0);
  const myTargets = demoCo ? new Map() : await loadCompanyTargets(me.companyId);
  const meetLookup = meetingsLookup(myTargets, me.email, monthlyMeetTarget);
  const target = (key: PerfKpiKey) => {
    if (key === "meetings" && !demoCo) {
      const t = proratedTargetByMonth(meetLookup, range);
      if (t > 0) return Math.max(1, Math.round(t));
    }
    const monthly = key === "meetings" && monthlyMeetTarget > 0 ? monthlyMeetTarget : MONTHLY_TARGETS[key];
    return Math.max(1, Math.round(proratedTarget(monthly, range)));
  };
  const values: Record<PerfKpiKey, { value: number; prev: number }> = {
    emails: { value: emailsNow, prev: emailsPrev },
    calls: { value: callsNow, prev: callsPrev },
    linkedin: { value: liNow, prev: liPrev },
    replies: { value: repliesNow, prev: repliesPrev },
    meetings: { value: meetNow, prev: meetPrev },
    pipeline: { value: pipeNow, prev: pipePrev },
  };
  const keys: PerfKpiKey[] = ["emails", "calls", "linkedin", "replies", "meetings", "pipeline"];
  const kpis: PerfKpi[] = keys.map((key) => {
    const v = live[key] ? values[key] : DEMO_KPIS[key];
    return { key, value: v.value, prev: v.prev, target: live[key] ? target(key) : MONTHLY_TARGETS[key], live: live[key] };
  });

  const anyTrend = live.emails || live.calls || live.linkedin || live.meetings;
  const series = (m: Map<string, number>) => trendDays.map((d) => m.get(d) || 0);
  const trend = anyTrend
    ? { days: trendDays, emails: series(sentByDay), calls: series(callsByDay), linkedin: series(liByDay), replies: series(repliedByDay), meetings: series(meetByDay) }
    : demoTrend(trendDays);

  const heatThreads = threads.filter((t) => t.lastReplyAt && new Date(t.lastReplyAt) >= ninety);
  const heatCount = PERSONAS.map(() => Array.from({ length: 7 }, () => 0));
  const heatHours = PERSONAS.map(() => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0)));
  for (const t of heatThreads) {
    const d = new Date(t.lastReplyAt as Date);
    const r = PERSONAS.indexOf(personaOf(String(t.leadTitle || "")));
    const c = (d.getDay() + 6) % 7;
    heatCount[r][c] += 1;
    heatHours[r][c][d.getHours()] += 1;
  }
  const heatReal = heatThreads.length >= 10;
  const heatLive = heatReal || !demoCo;
  const heatmap: PerfPayload["heatmap"] = heatLive
    ? {
      personas: PERSONAS,
      count: heatCount,
      rate: heatCount.map((row) => {
        const total = row.reduce((a, b) => a + b, 0);
        return row.map((v) => (total ? Math.round((v / total) * 100) : 0));
      }),
      window: heatHours.map((row) => row.map((hours) => {
        let best = 9, bestN = -1;
        for (let h = 0; h < 23; h++) {
          const n = hours[h] + hours[h + 1];
          if (n > bestN) { bestN = n; best = h; }
        }
        return bestN > 0 ? `${hourLabel(best)} – ${hourLabel(best + 2)}` : "No replies";
      })),
    }
    : DEMO_HEATMAP;

  const personaReplies = new Map<string, number>();
  for (const t of threads) {
    if (!t.lastReplyAt || !inRange(dayKey(new Date(t.lastReplyAt).toISOString()), range)) continue;
    const p = personaOf(String(t.leadTitle || ""));
    personaReplies.set(p, (personaReplies.get(p) || 0) + 1);
  }
  const personaReal = personaReplies.size > 0 || personaMeet.size > 0;
  const personaLive = personaReal || !demoCo;
  const persona = personaLive
    ? {
      replies: PERSONAS.map((p) => ({ persona: p, value: personaReplies.get(p) || 0 })),
      meetings: PERSONAS.map((p) => ({ persona: p, value: personaMeet.get(p) || 0 })),
    }
    : DEMO_PERSONA;

  const channelLive = live.emails || live.calls || live.linkedin || !demoCo;
  const channel = channelLive ? { email: repliesNow, linkedin: liReplies, calls: connected, others: 0 } : DEMO_CHANNEL;

  const campaignRows = Array.from(perCampaign.entries())
    .map(([id, r]) => {
      const meta = campByLocal.get(id);
      const cm = campMeet.get(id) || { meetings: 0, pipeline: 0 };
      return {
        id,
        name: String(meta?.name || "Campaign"),
        sent: r.sent,
        replyPct: r.sent ? Math.round((r.replied / r.sent) * 100) : 0,
        meetings: cm.meetings,
        pipeline: cm.pipeline,
        href: `/campaigns/${encodeURIComponent(id)}`,
      };
    })
    .filter((r) => r.sent > 0)
    .sort((a, b) => b.sent - a.sent);
  const campaignsLive = campaignRows.length > 0 || !demoCo;

  const snapBySl = new Map(snapshots.filter((s) => s.smartleadCampaignId).map((s) => [Number(s.smartleadCampaignId), s]));
  const templateRows = templates
    .map((t) => {
      let sent = 0, replied = 0;
      for (const cid of t.linkedCampaignIds || []) {
        const s = snapBySl.get(Number(cid));
        const an = (s?.analytics || {}) as Record<string, unknown>;
        sent += Number(an.sent_count) || 0;
        replied += Number(s?.uniqueReplies) || Number(an.reply_count) || 0;
      }
      return { id: t.id, name: t.name, replyPct: sent ? Math.round((replied / sent) * 100) : 0, used: sent, href: `/templates?id=${encodeURIComponent(t.id)}` };
    })
    .filter((t) => t.used > 0)
    .sort((a, b) => b.replyPct - a.replyPct || b.used - a.used);
  const templatesLive = templateRows.length > 0 || !demoCo;

  const insights: PerfInsight[] = [];
  const pushDemoInsight = (i: number) => { if (demoCo) insights.push(DEMO_INSIGHTS[i]); };
  if (live.emails && emailsNow > 0) {
    const rNow = repliesNow / Math.max(1, emailsNow);
    const rPrev = emailsPrev > 0 ? repliesPrev / emailsPrev : 0;
    const ch = rPrev > 0 ? Math.round(((rNow - rPrev) / rPrev) * 100) : 0;
    const top = campaignRows.slice().sort((a, b) => b.replyPct - a.replyPct)[0];
    insights.push(ch >= 0
      ? { kind: "reply", title: "Strong reply rate this period", body: `Your reply rate is ${ch}% higher than the previous period${top ? `, led by ${top.name} (${top.replyPct}%)` : ""}.`, href: "/campaigns" }
      : { kind: "reply", title: "Reply rate dipped", body: `Your reply rate is ${Math.abs(ch)}% lower than the previous period. Review your openers${top ? ` — ${top.name} is still converting at ${top.replyPct}%` : ""}.`, href: "/campaigns" });
  } else pushDemoInsight(0);
  if (heatReal) {
    const byDay = Array.from({ length: 7 }, (_, c) => heatCount.reduce((s, row) => s + row[c], 0));
    const avg = byDay.reduce((a, b) => a + b, 0) / 7;
    const best = byDay.indexOf(Math.max(...byDay));
    const hours = Array.from({ length: 24 }, (_, h) => heatHours.reduce((s, row) => s + row[best][h], 0));
    let bh = 9, bn = -1;
    for (let h = 0; h < 23; h++) if (hours[h] + hours[h + 1] > bn) { bn = hours[h] + hours[h + 1]; bh = h; }
    const dayName = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"][best];
    insights.push({ kind: "time", title: "Best time to reach out", body: `You get ${(byDay[best] / Math.max(1, avg)).toFixed(1)}x more replies on ${dayName} between ${hourLabel(bh)} – ${hourLabel(bh + 2)}.`, href: "/tasks" });
  } else pushDemoInsight(1);
  if (personaReal) {
    const rows = persona.replies.filter((p) => p.persona !== "Others");
    const total = persona.replies.reduce((s, p) => s + p.value, 0);
    const top = rows.slice().sort((a, b) => b.value - a.value)[0];
    if (top && top.value > 0) {
      insights.push({ kind: "persona", title: "Top performing persona", body: `${top.persona} contacts drive ${Math.round((top.value / Math.max(1, total)) * 100)}% of your replies. Consider focusing more outreach here.`, href: "/leads" });
    } else pushDemoInsight(2);
  } else pushDemoInsight(2);
  if (live.meetings) {
    const t = target("meetings");
    const diff = Math.round(((meetNow - t) / t) * 100);
    insights.push(diff >= 0
      ? { kind: "target", title: "You're on track!", body: `You're ${diff}% ahead of your meetings target (${meetNow} of ${t}). Keep the momentum going!`, href: "/meetings" }
      : { kind: "target", title: "Meetings behind target", body: `You've booked ${meetNow} of ${t} meetings — ${t - meetNow} more to hit target. Prioritise follow-ups on warm replies.`, href: "/meetings" });
  } else pushDemoInsight(3);
  if (live.calls && callsNow > 0) {
    insights.push({ kind: "calls", title: "Call connect rate", body: `${connected} of ${callsNow} calls connected (${Math.round((connected / callsNow) * 100)}%) this period.`, href: "/dialer" });
  } else pushDemoInsight(4);
  if (live.linkedin && liNow > 0) {
    insights.push({ kind: "linkedin", title: "LinkedIn activity", body: `${liNow} LinkedIn touches this period (${pctChange(liNow, liPrev) >= 0 ? "up" : "down"} ${Math.abs(pctChange(liNow, liPrev))}% on the previous period).`, href: "/campaigns?ch=linkedin" });
  } else pushDemoInsight(5);

  const payload: PerfPayload & { pipelineLabel: string } = {
    range,
    live: { trend: anyTrend, heatmap: heatLive, persona: personaLive, channel: channelLive, campaigns: campaignsLive, templates: templatesLive },
    kpis,
    trend,
    heatmap,
    persona,
    channel,
    campaigns: campaignsLive ? campaignRows.slice(0, 5) : DEMO_CAMPAIGNS,
    templates: templatesLive ? templateRows.slice(0, 5) : DEMO_TEMPLATES,
    insights,
    pipelineLabel: formatInrCompact(kpis[5].value),
  };
  return NextResponse.json(payload);
}
