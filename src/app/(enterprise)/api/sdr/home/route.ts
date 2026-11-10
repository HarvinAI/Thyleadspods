import { NextRequest, NextResponse } from "next/server";
import { isDemoIdentity } from "@/lib/enterprise/demo-company";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import ClientCampaign from "@/lib/models/client-campaign";
import ClientDetail from "@/lib/models/client-detail";
import ProjectAccount from "@/lib/models/project-account";
import InboxThread from "@/lib/models/inbox-thread";
import DialerCallOwner from "@/lib/models/dialer-call-owner";
import { dayKey, shiftDay, todayKey } from "@/lib/day-key";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import TalAccount from "@/lib/models/tal-account";
import { SignalReveal } from "@/lib/enterprise/signal-reveal";
import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { minutesOfDay } from "@/lib/enterprise/command-center";
import {
  DEMO_HOME_ACCOUNTS,
  DEMO_HOME_ACTIVITY,
  DEMO_HOME_KPIS,
  demoScheduleFor,
  type ChipTone,
  type HomeAccount,
  type HomeActivity,
  type HomePayload,
  type HomeScheduleItem,
  type HomeTag,
  type MemberSignal,
  type ReasonKind,
} from "@/lib/enterprise/sdr-demo-home";

export const dynamic = "force-dynamic";

const DAILY_CALL_TARGET = 30;

type SignalDetail = { detected?: boolean; strength?: number; recencyDays?: number | null; evidence?: string[] };
type AccountDoc = {
  projectId: string; domain: string; company?: string; extras?: Record<string, unknown>; tags?: string[]; leadCount?: number;
  score?: number | null; signalScore?: number | null; signals?: Record<string, SignalDetail> | null; verified?: boolean;
  inCampaignAt?: Date | null; campaignNames?: Record<string, string>;
};
type ThreadDoc = {
  threadKey?: string; leadFirstName?: string; leadLastName?: string; leadEmail?: string; leadCompany?: string;
  category?: string; lastReplyAt?: Date | null;
};
type MeetingDoc = {
  projectId: string; id: string; meetingDate?: string; meetingTime?: string; meetingStatus?: string; companyName?: string;
  contactName?: string; meetingFollowupAt?: Date | null; meetingFollowupKind?: string; createdAt?: Date;
};

function pick(ex: Record<string, unknown>, keys: string[]): string {
  for (const k of Object.keys(ex)) {
    if (keys.includes(k.toLowerCase().replace(/[^a-z]/g, ""))) {
      const v = String(ex[k] ?? "").trim();
      if (v) return v;
    }
  }
  return "";
}

function agoLong(d?: Date | string | null): string {
  if (!d) return "";
  const ms = Date.now() - new Date(d).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return "Just now";
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  const m = Math.floor(days / 30);
  return `${m} month${m === 1 ? "" : "s"} ago`;
}

function agoShort(d?: Date | string | null): string {
  if (!d) return "";
  const ms = Date.now() - new Date(d).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "now";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

function chipFor(category: string): { label: string; tone: ChipTone } | undefined {
  const c = category.toLowerCase();
  if (!c) return undefined;
  if (c.includes("out of office") || c.includes("ooo")) return { label: "Out of Office", tone: "slate" };
  if (c.includes("not interested") || c.includes("do not contact") || c.includes("dnc")) return { label: "Not Interested", tone: "red" };
  if (c.includes("meeting")) return { label: "Meeting Request", tone: "blue" };
  if (c.includes("interested") || c.includes("positive")) return { label: "Positive", tone: "green" };
  if (c.includes("information")) return { label: "Info Request", tone: "orange" };
  if (c.includes("wrong")) return { label: "Wrong Person", tone: "slate" };
  return { label: category.slice(0, 18), tone: "slate" };
}

const SIGNAL_REASON: Record<string, { kind: ReasonKind; label: string }> = {
  hiring: { kind: "hiring", label: "Hiring" },
  bulkHiring: { kind: "team", label: "Bulk hiring" },
  funding: { kind: "funding", label: "Recently raised funding" },
  expansion: { kind: "expansion", label: "Expanding" },
  firing: { kind: "traffic", label: "Restructuring" },
};

function reasonsOf(a: AccountDoc): HomeAccount["reasons"] {
  const out: HomeAccount["reasons"] = [];
  const entries = Object.entries(a.signals || {})
    .filter(([k, v]) => v?.detected && SIGNAL_REASON[k])
    .sort((x, y) => (Number(y[1].strength) || 0) - (Number(x[1].strength) || 0));
  for (const [k, v] of entries) {
    const ev = String(v.evidence?.[0] || "").replace(/\s+/g, " ").trim();
    out.push({ kind: SIGNAL_REASON[k].kind, text: ev ? (ev.length > 46 ? `${ev.slice(0, 45)}…` : ev) : SIGNAL_REASON[k].label });
    if (out.length >= 2) return out;
  }
  if ((a.leadCount || 0) > 0) out.push({ kind: "contacts", text: `${a.leadCount} contacts mapped` });
  if (out.length < 2) out.push({ kind: "fit", text: a.verified ? "Verified Target Profile match" : "Matches your Target Profile" });
  return out.slice(0, 2);
}

function tagOf(a: AccountDoc): HomeTag {
  const tags = (a.tags || []).map((t) => t.toLowerCase());
  if (tags.includes("priority")) return "Prioritized by SDR Head";
  if (a.signals?.funding?.detected || a.signals?.expansion?.detected) return "Intent Signal";
  if ((Number(a.signalScore) || 0) >= 60) return "High Intent";
  if (a.inCampaignAt && Date.now() - new Date(a.inCampaignAt).getTime() < 14 * 86_400_000) return "Engagement Spike";
  return "Harvin Priority";
}

function scheduleFrom(meetings: MeetingDoc[], day: string, clientOf: (id: string) => string): HomeScheduleItem[] {
  const items: HomeScheduleItem[] = [];
  for (const m of meetings) {
    const status = String(m.meetingStatus || "");
    const who = [m.companyName || clientOf(m.projectId), m.contactName].filter(Boolean).join(" – ");
    if (dayKey(m.meetingDate) === day && status !== "pipeline") {
      const followup = status === "postMeetingFollowups";
      items.push({
        id: `m-${m.projectId}-${m.id}`,
        minutes: minutesOfDay(m.meetingTime),
        title: followup ? "Follow-up Meeting" : status === "scheduled" ? "Discovery Meeting" : "Meeting",
        sub: who || "Meeting",
        kind: "meeting",
        href: "/meetings",
      });
    }
    if (m.meetingFollowupAt) {
      const at = new Date(m.meetingFollowupAt);
      if (dayKey(at.toISOString()) === day) {
        items.push({
          id: `f-${m.projectId}-${m.id}`,
          minutes: at.getHours() * 60 + at.getMinutes(),
          title: m.meetingFollowupKind === "meeting" ? "Follow-up Meeting" : "Follow-up Call",
          sub: who || "Follow-up",
          kind: m.meetingFollowupKind === "meeting" ? "meeting" : "call",
          href: m.meetingFollowupKind === "meeting" ? "/meetings" : "/dialer",
        });
      }
    }
  }
  return items.sort((a, b) => a.minutes - b.minutes);
}

function demoPayload(name: string, day: string, today: string): HomePayload {
  return {
    name,
    live: { kpis: false, priority: false, schedule: false, activity: false },
    kpis: DEMO_HOME_KPIS,
    priority: DEMO_HOME_ACCOUNTS,
    schedule: { day, items: demoScheduleFor(day, today) },
    activity: DEMO_HOME_ACTIVITY,
  };
}

const SIGNAL_KIND: Record<string, ReasonKind> = { funding: "funding", hiring: "hiring", scaling: "expansion", acquisition: "launch", layoff: "team" };

async function memberPayload(me: SdrIdentity, day: string): Promise<HomePayload> {
  await connectDB();
  const tal = await TalAccount.find({ companyId: me.companyId, ownerEmail: me.email }).sort({ assignedAt: -1 }).limit(500)
    .select("projectId domain name score assignedAt").lean<Array<{ projectId: string; domain: string; name?: string; score?: number; assignedAt?: Date | null }>>();
  const domains = Array.from(new Set(tal.map((t) => t.domain)));
  const [pas, reveals] = await Promise.all([
    domains.length ? ProjectAccount.find({ projectId: { $in: Array.from(new Set(tal.map((t) => t.projectId))) }, domain: { $in: domains } }).select("projectId domain company extras").lean<AccountDoc[]>() : Promise.resolve([] as AccountDoc[]),
    domains.length ? SignalReveal.find({ companyId: me.companyId, domain: { $in: domains } }).select("domain signals").lean<Array<{ domain: string; signals?: Array<{ type?: string; title?: string; url?: string; source?: string; publishedAt?: string }> }>>() : Promise.resolve([]),
  ]);
  const paBy = new Map(pas.map((p) => [`${p.projectId}|${p.domain}`, p]));
  const sigBy = new Map(reveals.map((r) => [r.domain, (r.signals || []).filter((x) => x.title)]));
  const weekAgo = Date.now() - 7 * 86_400_000;
  const priority: HomeAccount[] = tal.map((t) => {
    const pa = paBy.get(`${t.projectId}|${t.domain}`);
    const ex = (pa?.extras || {}) as Record<string, unknown>;
    const emp = pick(ex, ["employees", "employeecount", "companysize", "size", "headcount", "numberofemployees"]);
    const sigs = sigBy.get(t.domain) || [];
    const reasons = sigs.slice(0, 2).map((x) => {
      const text = String(x.title || "").replace(/\s+/g, " ").trim();
      return { kind: SIGNAL_KIND[x.type || ""] || ("content" as ReasonKind), text: text.length > 60 ? `${text.slice(0, 59)}…` : text };
    });
    if (reasons.length === 0) reasons.push({ kind: "fit", text: "Matches your Target Profile" });
    return {
      domain: t.domain, projectId: t.projectId, name: pa?.company || t.name || t.domain,
      industry: pick(ex, ["industry", "category", "sector", "vertical"]) || "—",
      employees: emp ? (/emp/i.test(emp) ? emp : `${emp} emp.`) : "",
      tag: sigs.length ? "Intent Signal" : "Assigned to you",
      reasons,
      fit: Math.max(0, Math.min(100, Math.round(Number(t.score || 0)))),
      lastActivity: "Assigned to you",
      lastActivityAgo: agoLong(t.assignedAt),
    };
  });
  const nameBy = new Map(priority.map((p) => [p.domain, p]));
  const signals: MemberSignal[] = reveals.flatMap((r) => (r.signals || []).filter((x) => x.title).map((x) => ({
    title: String(x.title), url: String(x.url || ""), source: String(x.source || ""), at: String(x.publishedAt || ""), type: String(x.type || ""),
    company: nameBy.get(r.domain)?.name || r.domain, domain: r.domain, projectId: nameBy.get(r.domain)?.projectId || "",
  }))).sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0)).slice(0, 8);
  return {
    name: me.name,
    live: { kpis: true, priority: true, schedule: false, activity: false },
    kpis: { newReplies: 0, newRepliesDelta: 0, priorityAccounts: tal.length, priorityFromHead: tal.length, followUpsDue: 0, followUpsHigh: 0, meetingsToday: 0, meetingsTodaySub: "", callsRemaining: 0, callsOnTrack: true, meetingsBooked: 0, meetingsBookedDelta: 0 },
    priority,
    schedule: { day, items: [] },
    activity: [],
    member: {
      assigned: tal.length,
      newThisWeek: tal.filter((t) => t.assignedAt && new Date(t.assignedAt).getTime() >= weekAgo).length,
      withSignals: priority.filter((p) => (sigBy.get(p.domain) || []).length > 0).length,
      strongFit: priority.filter((p) => p.fit >= 70).length,
      signals,
    },
  };
}

export async function GET(req: NextRequest) {
  const me = await sdrIdentity(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  if (DATA_BUILDING_ONLY) return NextResponse.json(await memberPayload(me, dayKey(req.nextUrl.searchParams.get("day") || "") || todayKey()));

  const today = todayKey();
  const day = dayKey(req.nextUrl.searchParams.get("day") || "") || today;
  const projectIds = me.projectIds;
  const demoCo = isDemoIdentity(me);
  if (projectIds.length === 0 && demoCo) return NextResponse.json(demoPayload(me.name, day, today));

  await connectDB();
  const clientName = new Map(me.projects.map((p) => [p.id, p.clientName]));
  const campaigns = await ClientCampaign.find({ projectId: { $in: projectIds } })
    .select("smartleadCampaignId")
    .lean<Array<{ smartleadCampaignId?: number | null }>>();
  const slIds = campaigns.map((c) => Number(c.smartleadCampaignId)).filter((n) => Number.isFinite(n) && n > 0);

  const now = Date.now();
  const weekAgo = new Date(now - 7 * 86_400_000);
  const twoWeeksAgo = new Date(now - 14 * 86_400_000);
  const startOfToday = new Date(`${today}T00:00:00`);
  const threadScope = { campaignId: { $in: slIds }, archivedAt: null };
  const accountScope = { projectId: { $in: projectIds }, dnc: { $ne: true }, junk: { $ne: true } };
  const accountFields = "projectId domain company extras tags leadCount score signalScore signals verified inCampaignAt campaignNames";

  const [
    anyThread, unread, repliesNow, repliesPrev, followUps, recentThreads,
    priorityDocs, intentDocs, meetings, anyCalls, callsToday,
  ] = await Promise.all([
    slIds.length ? InboxThread.exists(threadScope) : Promise.resolve(null),
    slIds.length ? InboxThread.countDocuments({ ...threadScope, lastReplyAt: { $gte: weekAgo }, locallyReadAt: null }) : Promise.resolve(0),
    slIds.length ? InboxThread.countDocuments({ ...threadScope, lastReplyAt: { $gte: weekAgo } }) : Promise.resolve(0),
    slIds.length ? InboxThread.countDocuments({ ...threadScope, lastReplyAt: { $gte: twoWeeksAgo, $lt: weekAgo } }) : Promise.resolve(0),
    slIds.length
      ? InboxThread.find({ ...threadScope, lastReplyAt: { $gte: twoWeeksAgo }, hasSentReply: { $ne: true } }).select("category").limit(1000).lean<Array<{ category?: string }>>()
      : Promise.resolve([] as Array<{ category?: string }>),
    slIds.length
      ? InboxThread.find(threadScope).sort({ lastReplyAt: -1 }).limit(8).select("threadKey leadFirstName leadLastName leadEmail leadCompany category lastReplyAt").lean<ThreadDoc[]>()
      : Promise.resolve([] as ThreadDoc[]),
    ProjectAccount.find({ ...accountScope, tags: { $regex: /^priority$/i } }).sort({ score: -1, signalScore: -1 }).limit(7).select(accountFields).lean<AccountDoc[]>(),
    ProjectAccount.find({ ...accountScope, $or: [{ signalScore: { $gt: 0 } }, { score: { $gt: 0 } }] }).sort({ signalScore: -1, score: -1 }).limit(10).select(accountFields).lean<AccountDoc[]>(),
    ClientDetail.find({ projectId: { $in: projectIds } })
      .select("projectId id meetingDate meetingTime meetingStatus companyName contactName meetingFollowupAt meetingFollowupKind createdAt")
      .sort({ updatedAt: -1 })
      .limit(5000)
      .lean<MeetingDoc[]>(),
    DialerCallOwner.exists({ memberEmail: me.email }),
    DialerCallOwner.countDocuments({ memberEmail: me.email, at: { $gte: startOfToday } }),
  ]);

  const seen = new Set<string>();
  const accounts: AccountDoc[] = [];
  for (const a of [...priorityDocs, ...intentDocs]) {
    const k = `${a.projectId}|${a.domain}`;
    if (seen.has(k) || !a.domain) continue;
    seen.add(k);
    accounts.push(a);
    if (accounts.length >= 7) break;
  }

  const lastByDomain = new Map<string, ThreadDoc>();
  const domains = accounts.map((a) => a.domain.toLowerCase().replace(/^www\./, "")).filter(Boolean);
  if (domains.length && slIds.length) {
    const esc = domains.map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const hits = await InboxThread.find({ ...threadScope, leadEmail: { $regex: new RegExp(`@(${esc})$`, "i") } })
      .sort({ lastReplyAt: -1 }).limit(60).select("leadEmail lastReplyAt category").lean<ThreadDoc[]>();
    for (const h of hits) {
      const d = String(h.leadEmail || "").split("@")[1]?.toLowerCase() || "";
      if (d && !lastByDomain.has(d)) lastByDomain.set(d, h);
    }
  }

  const priority: HomeAccount[] = accounts.map((a) => {
    const ex = (a.extras || {}) as Record<string, unknown>;
    const emp = pick(ex, ["employees", "employeecount", "companysize", "size", "headcount", "numberofemployees"]);
    const hit = lastByDomain.get(a.domain.toLowerCase().replace(/^www\./, ""));
    let lastActivity = "";
    let lastActivityAgo = "";
    if (hit?.lastReplyAt) {
      lastActivity = "Replied to email";
      lastActivityAgo = agoLong(hit.lastReplyAt);
    } else if (a.inCampaignAt) {
      lastActivity = "Added to campaign";
      lastActivityAgo = agoLong(a.inCampaignAt);
    }
    return {
      domain: a.domain,
      projectId: a.projectId,
      name: a.company || a.domain,
      industry: pick(ex, ["industry", "category", "sector", "vertical"]) || clientName.get(a.projectId) || "—",
      employees: emp ? (/emp/i.test(emp) ? emp : `${emp} emp.`) : "",
      tag: tagOf(a),
      reasons: reasonsOf(a),
      fit: Math.max(0, Math.min(100, Math.round(Number(a.score ?? a.signalScore ?? 0) || 0))),
      lastActivity,
      lastActivityAgo,
    };
  });

  const monthStart = `${today.slice(0, 8)}01`;
  const span = Math.round((new Date(`${today}T00:00:00`).getTime() - new Date(`${monthStart}T00:00:00`).getTime()) / 86_400_000);
  const prevMonthStart = (() => {
    const d = new Date(`${monthStart}T00:00:00`);
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  })();
  const prevMonthTo = shiftDay(prevMonthStart, span);
  let bookedNow = 0;
  let bookedPrev = 0;
  const todays: MeetingDoc[] = [];
  for (const m of meetings) {
    const k = dayKey(m.meetingDate);
    if (!k || String(m.meetingStatus || "") === "pipeline") continue;
    if (k >= monthStart && k <= today) bookedNow += 1;
    if (k >= prevMonthStart && k <= prevMonthTo && k < monthStart) bookedPrev += 1;
    if (k === today) todays.push(m);
  }
  const nowMins = new Date().getHours() * 60 + new Date().getMinutes();
  const upcoming = todays.map((m) => minutesOfDay(m.meetingTime)).filter((x) => x < 24 * 60 && x >= nowMins).sort((a, b) => a - b)[0];
  const clock = (mins: number) => {
    const h = Math.floor(mins / 60);
    return `${h % 12 === 0 ? 12 : h % 12}:${String(mins % 60).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
  };

  const hasThreads = !!anyThread || !demoCo;
  const hasMeetings = meetings.length > 0 || !demoCo;
  const hasCalls = !!anyCalls || !demoCo;
  const hasAccounts = accounts.length > 0 || !demoCo;
  const pctChange = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : a > 0 ? 100 : 0);
  const hot = followUps.filter((t) => /interested|meeting|information/i.test(String(t.category || "")) && !/not interested/i.test(String(t.category || ""))).length;
  const expectedByNow = Math.round((DAILY_CALL_TARGET * Math.min(1, Math.max(0, (nowMins - 9 * 60) / (9 * 60)))));

  const kpis = {
    newReplies: hasThreads ? unread : DEMO_HOME_KPIS.newReplies,
    newRepliesDelta: hasThreads ? pctChange(repliesNow, repliesPrev) : DEMO_HOME_KPIS.newRepliesDelta,
    priorityAccounts: hasAccounts ? accounts.length : DEMO_HOME_KPIS.priorityAccounts,
    priorityFromHead: hasAccounts ? priorityDocs.length : DEMO_HOME_KPIS.priorityFromHead,
    followUpsDue: hasThreads ? followUps.length : DEMO_HOME_KPIS.followUpsDue,
    followUpsHigh: hasThreads ? hot : DEMO_HOME_KPIS.followUpsHigh,
    meetingsToday: hasMeetings ? todays.length : DEMO_HOME_KPIS.meetingsToday,
    meetingsTodaySub: hasMeetings
      ? todays.length === 0 ? "None scheduled" : upcoming !== undefined ? `Next at ${clock(upcoming)}` : "All done for today"
      : DEMO_HOME_KPIS.meetingsTodaySub,
    callsRemaining: hasCalls ? Math.max(0, DAILY_CALL_TARGET - callsToday) : DEMO_HOME_KPIS.callsRemaining,
    callsOnTrack: hasCalls ? callsToday >= expectedByNow : DEMO_HOME_KPIS.callsOnTrack,
    meetingsBooked: hasMeetings ? bookedNow : DEMO_HOME_KPIS.meetingsBooked,
    meetingsBookedDelta: hasMeetings ? pctChange(bookedNow, bookedPrev) : DEMO_HOME_KPIS.meetingsBookedDelta,
  };

  const activity: Array<HomeActivity & { at: number }> = [];
  for (const t of recentThreads) {
    const name = [t.leadFirstName, t.leadLastName].filter(Boolean).join(" ").trim() || String(t.leadEmail || "Lead");
    const chip = chipFor(String(t.category || ""));
    activity.push({
      id: `t-${t.threadKey}`,
      kind: chip?.label === "Out of Office" ? "ooo" : "reply",
      name,
      company: t.leadCompany || String(t.leadEmail || "").split("@")[1] || "",
      action: "Replied to your email",
      ago: agoShort(t.lastReplyAt),
      chip,
      href: "/inbox",
      at: t.lastReplyAt ? new Date(t.lastReplyAt).getTime() : 0,
    });
  }
  const recentMeetings = meetings
    .filter((m) => m.createdAt && String(m.meetingStatus || "") !== "pipeline")
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    .slice(0, 4);
  for (const m of recentMeetings) {
    activity.push({
      id: `mb-${m.projectId}-${m.id}`,
      kind: "meeting",
      name: m.contactName || m.companyName || "Contact",
      company: m.companyName || clientName.get(m.projectId) || "",
      action: dayKey(m.meetingDate) ? `Meeting booked for ${new Date(`${dayKey(m.meetingDate)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "Meeting booked",
      ago: agoShort(m.createdAt),
      chip: { label: "Meeting", tone: "blue" },
      href: "/meetings",
      at: new Date(m.createdAt || 0).getTime(),
    });
  }
  activity.sort((a, b) => b.at - a.at);

  const realSchedule = scheduleFrom(meetings, day, (id) => clientName.get(id) || "");
  const payload: HomePayload = {
    name: me.name,
    live: { kpis: hasThreads || hasMeetings || hasCalls || hasAccounts, priority: priority.length > 0 || !demoCo, schedule: hasMeetings, activity: activity.length > 0 || !demoCo },
    kpis,
    priority: priority.length || !demoCo ? priority : DEMO_HOME_ACCOUNTS,
    schedule: { day, items: hasMeetings ? realSchedule : demoScheduleFor(day, today) },
    activity: activity.length || !demoCo ? activity.slice(0, 5).map((a) => ({ id: a.id, kind: a.kind, name: a.name, company: a.company, action: a.action, ago: a.ago, chip: a.chip, href: a.href })) : DEMO_HOME_ACTIVITY,
  };
  return NextResponse.json(payload);
}
