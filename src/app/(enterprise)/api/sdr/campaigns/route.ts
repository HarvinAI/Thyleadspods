import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ClientDetail from "@/lib/models/client-detail";
import HeyreachLink from "@/lib/models/heyreach-link";
import UserModel from "@/lib/models/user";
import { sdrIdentity, type SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { getCachedResponse } from "@/lib/route-cache";
import { sdrLinkedInCachePrefix } from "@/lib/enterprise/sdr-campaign-scope";
import { heyreachConfigured, heyreachAllCampaigns, heyreachAllSenders, heyreachStatsFor, type HeyreachDayStat } from "@/lib/heyreach";
import type { SdrCampaignCard, SdrCampaignStatus, SdrCampaignsPayload, SdrStepStat, SdrTopMessage, SdrTrendPoint } from "@/lib/enterprise/sdr-demo-campaigns";

export const dynamic = "force-dynamic";

type Raw = Record<string, unknown>;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown) => (v == null ? "" : String(v));

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function rangeStart(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return isoDay(d);
}

function emptySeries(days: number): SdrTrendPoint[] {
  const out: SdrTrendPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - i);
    out.push({ date: isoDay(d), a: 0, b: 0, c: 0, d: 0 });
  }
  return out;
}

function emailStatus(raw: string): SdrCampaignStatus {
  const s = raw.toLowerCase();
  if (s === "active") return "active";
  if (s === "paused") return "paused";
  if (s === "completed" || s === "archived") return "completed";
  return "draft";
}

function liStatus(raw: string): SdrCampaignStatus {
  const s = raw.toUpperCase();
  if (s.includes("PAUSE")) return "paused";
  if (s.includes("PROGRESS") || s.includes("ACTIVE") || s.includes("START") || s.includes("RUNNING")) return "active";
  if (s.includes("FINISH") || s.includes("COMPLETE") || s.includes("CANCEL") || s.includes("STOP") || s.includes("FAIL")) return "completed";
  return "draft";
}

function nameFromEmail(email: string): string {
  const local = (email || "").split("@")[0] || "";
  return local.split(/[._-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function stripHtml(html: string): string {
  return html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

async function emailPayload(me: SdrIdentity, days: number): Promise<SdrCampaignsPayload> {
  const pids = me.projectIds;
  const clientBy = new Map(me.projects.map((p) => [p.id, p.clientName]));
  const campaigns = pids.length
    ? await ClientCampaign.find({ projectId: { $in: pids }, archived: { $ne: true }, status: { $ne: "archived" } })
      .select("id projectId name status owner description createdAt updatedAt statusUpdatedAt smartleadCampaignId sequenceSteps targetLeads month year tags createdBy pausedBy")
      .sort({ updatedAt: -1 })
      .lean<Raw[]>()
    : [];
  const ids = campaigns.map((c) => str(c.id)).filter(Boolean);
  const snaps = ids.length
    ? await CampaignSnapshot.find({ localId: { $in: ids } })
      .select("localId analytics totalLeads uniqueReplies positiveReplies dailyReach sequenceBreakup sequences syncedAt")
      .lean<Raw[]>()
    : [];
  const snapBy = new Map(snaps.map((s) => [str(s.localId), s]));

  const meetingRows = pids.length
    ? await ClientDetail.aggregate<{ _id: { p: string; m: string; y: number }; n: number }>([
      { $match: { projectId: { $in: pids }, meetingStatus: { $in: ["scheduled", "done"] } } },
      { $group: { _id: { p: "$projectId", m: "$month", y: "$year" }, n: { $sum: 1 } } },
    ]).catch(() => [])
    : [];
  const meetingsBy = new Map(meetingRows.map((r) => [`${r._id.p}|${r._id.m}|${r._id.y}`, r.n]));

  const from = rangeStart(days);
  const rangeMeetings = pids.length
    ? await ClientDetail.aggregate<{ _id: string; n: number }>([
      { $match: { projectId: { $in: pids }, meetingStatus: { $in: ["scheduled", "done"] }, outreachStatus: { $ne: "linkedin" }, meetingDate: { $gte: from } } },
      { $group: { _id: "$projectId", n: { $sum: 1 } } },
    ]).catch(() => [])
    : [];

  const creators = Array.from(new Set(campaigns.map((c) => str(c.createdBy).toLowerCase()).filter(Boolean)));
  const users = creators.length
    ? await UserModel.find({ email: { $in: creators } }).select("email name").lean<Array<{ email: string; name?: string }>>()
    : [];
  const nameBy = new Map(users.map((u) => [u.email.toLowerCase(), u.name || nameFromEmail(u.email)]));

  const series = emptySeries(days);
  const seriesBy = new Map(series.map((p) => [p.date, p]));
  const today = isoDay(new Date());
  const rangeByCampaign: SdrCampaignsPayload["rangeByCampaign"] = {};
  const top: SdrTopMessage[] = [];
  const stepBy = new Map<number, SdrStepStat>();

  const cards: SdrCampaignCard[] = campaigns.map((c) => {
    const id = str(c.id);
    const snap = snapBy.get(id);
    const a = ((snap?.analytics || {}) as Raw);
    const sent = num(a.unique_sent_count) || num(a.sent_count);
    const replies = num(snap?.uniqueReplies) || num(a.unique_reply_count) || num(a.reply_count);
    const positive = num(snap?.positiveReplies) || num(a.positive_reply_count);
    const leads = num(c.targetLeads) || num(snap?.totalLeads) || num((a.campaign_lead_stats as Raw | undefined)?.total) || num(a.total_count);
    const projectId = str(c.projectId);
    const meetings = meetingsBy.get(`${projectId}|${str(c.month)}|${num(c.year)}`) || 0;
    const reach = (Array.isArray(snap?.dailyReach) ? snap!.dailyReach : []) as Raw[];
    let lastDay = "";
    let lastCount = 0;
    const r = { sent: 0, s2: 0, s3: 0, s4: 0, s5: 0 };
    for (const d of reach) {
      const date = str(d.date).slice(0, 10);
      const sentD = num(d.sent);
      if (sentD > 0 && date >= lastDay) { lastDay = date; lastCount = sentD; }
      const p = seriesBy.get(date);
      if (!p) continue;
      p.a += sentD; p.b += num(d.opened); p.c += num(d.replied); p.d += num(d.bounced);
      r.sent += sentD; r.s2 += num(d.opened); r.s3 += num(d.replied);
    }
    const lifeReplies = replies || 1;
    r.s4 = Math.min(r.s3, Math.round(positive * (r.s3 / lifeReplies)));
    rangeByCampaign[id] = r;

    const steps = (Array.isArray(c.sequenceSteps) ? c.sequenceSteps : []) as Raw[];
    const platformSteps = (Array.isArray(snap?.sequences) ? snap!.sequences : []) as Raw[];
    for (const b of (Array.isArray(snap?.sequenceBreakup) ? snap!.sequenceBreakup : []) as Raw[]) {
      const stepNo = num(b.step);
      const bSent = num(b.sent);
      const bReplied = num(b.replied);
      if (stepNo > 0 && bSent > 0) {
        const agg = stepBy.get(stepNo) || { key: `step-${stepNo}`, label: `Step ${stepNo}`, sent: 0, opened: 0, accepted: 0, replied: 0, bounced: 0 };
        agg.sent += bSent; agg.opened += num(b.opened); agg.replied += bReplied; agg.bounced += num(b.bounced);
        stepBy.set(stepNo, agg);
      }
      if (!bSent || !bReplied) continue;
      const own = steps.find((x) => num(x.step) === stepNo);
      const plat = platformSteps.find((x) => num(x.seq_number) === stepNo);
      const variant = ((plat?.sequence_variants || plat?.seq_variants || []) as Raw[])[0] || {};
      const subject = str(own?.subject) || str(plat?.subject) || str(variant.subject);
      const body = stripHtml(str(own?.body) || str(plat?.email_body) || str(variant.email_body));
      const preview = subject ? (stepNo > 1 && body ? `Step ${stepNo}: ${subject}` : subject) : body.slice(0, 90);
      if (!preview) continue;
      top.push({ preview, campaign: str(c.name), campaignId: id, replies: bReplied, rate: Math.round((bReplied / bSent) * 1000) / 10 });
    }

    const owners = Array.from(new Set([
      str(c.owner).trim(),
      nameBy.get(str(c.createdBy).toLowerCase()) || "",
      me.name,
    ].filter(Boolean)));
    const status = emailStatus(str(c.status));
    const updatedAt = c.statusUpdatedAt ? new Date(c.statusUpdatedAt as string).toISOString() : c.updatedAt ? new Date(c.updatedAt as string).toISOString() : "";
    return {
      id,
      channel: "email",
      name: str(c.name) || "Untitled campaign",
      status,
      startedAt: c.createdAt ? new Date(c.createdAt as string).toISOString() : "",
      updatedAt,
      target: leads,
      sent,
      s3: replies,
      s4: positive,
      s5: meetings,
      opened: num(a.unique_open_count) || num(a.open_count),
      description: str(c.description),
      tags: Array.isArray(c.tags) ? (c.tags as unknown[]).map(str).filter(Boolean) : [],
      owners,
      lastActivityAt: status === "paused" ? updatedAt : lastDay ? (lastDay === today ? (snap?.syncedAt ? new Date(snap.syncedAt as string).toISOString() : new Date().toISOString()) : `${lastDay}T12:00:00.000Z`) : updatedAt,
      lastActivityCount: lastDay === today ? lastCount : 0,
      pausedByYou: status === "paused" && str(c.pausedBy).toLowerCase() === me.email,
      projectId,
      clientName: clientBy.get(projectId) || "",
      heyreachId: null,
      demo: false,
    };
  });

  const sum = (k: "a" | "b" | "c" | "d") => series.reduce((acc, p) => acc + p[k], 0);
  return {
    channel: "email",
    campaigns: cards,
    projects: me.projects.map((p) => ({ id: p.id, name: p.clientName })),
    range: {
      days, series,
      sent: sum("a"), s2: sum("b"), s3: sum("c"),
      s4: Object.values(rangeByCampaign).reduce((acc, x) => acc + x.s4, 0),
      s5: rangeMeetings.reduce((acc, x) => acc + x.n, 0),
    },
    rangeByCampaign,
    top: top.sort((x, y) => y.replies - x.replies).slice(0, 6),
    steps: Array.from(stepBy.entries()).sort((x, y) => x[0] - y[0]).map(([, s]) => s),
    configured: true,
  };
}

type LiDay = {
  date: string; sent: number; accepted: number; replies: number; interested: number;
  msgSent?: number; msgReplies?: number; inmailSent?: number; inmailReplies?: number;
};
type LiSnapshot = {
  campaigns: Array<{ id: number; name: string; status: string; totalUsers: number; finished: number; startedAt: string; owners: string[]; days: LiDay[] }>;
};

const LI_WINDOW_DAYS = 180;

async function computeLinkedIn(ids: number[]): Promise<LiSnapshot> {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - LI_WINDOW_DAYS);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date().toISOString();
  const [all, senders] = await Promise.all([heyreachAllCampaigns(), heyreachAllSenders().catch(() => [])]);
  const senderName = new Map(senders.map((s) => [s.id, [s.firstName, s.lastName].filter(Boolean).join(" ") || s.emailAddress || `Sender ${s.id}`]));
  const mine = all.filter((c) => ids.includes(c.id));
  const stats = await Promise.all(mine.map((c) => heyreachStatsFor([c.id], [], start.toISOString(), end).catch(() => null)));
  return {
    campaigns: mine.map((c, i) => ({
      id: c.id,
      name: c.name,
      status: c.status || "",
      totalUsers: num(c.progressStats?.totalUsers),
      finished: num(c.progressStats?.totalUsersFinished),
      startedAt: c.startedAt || c.creationTime || "",
      owners: (c.campaignAccountIds || []).map((a) => senderName.get(a) || "").filter(Boolean),
      days: Object.entries((stats[i] || {}) as Record<string, HeyreachDayStat>).map(([date, s]) => ({
        date: date.slice(0, 10),
        sent: s.connectionsSent || 0,
        accepted: s.connectionsAccepted || 0,
        replies: (s.totalMessageReplies || 0) + (s.totalInmailReplies || 0),
        interested: s.autoTaggedInterested || 0,
        msgSent: s.messagesSent || 0,
        msgReplies: s.totalMessageReplies || 0,
        inmailSent: s.inmailMessagesSent || 0,
        inmailReplies: s.totalInmailReplies || 0,
      })).sort((x, y) => x.date.localeCompare(y.date)),
    })),
  };
}

async function linkedInPayload(me: SdrIdentity, days: number): Promise<SdrCampaignsPayload> {
  const clientBy = new Map(me.projects.map((p) => [p.id, p.clientName]));
  const links = me.projectIds.length
    ? await HeyreachLink.find({ projectId: { $in: me.projectIds } }).lean<Array<{ projectId: string; campaignIds?: number[]; archivedCampaignIds?: number[] }>>()
    : [];
  const projectOf = new Map<number, string>();
  const archived = new Set<number>();
  for (const l of links) {
    for (const id of l.campaignIds || []) if (Number.isFinite(id)) projectOf.set(id, l.projectId);
    for (const id of l.archivedCampaignIds || []) archived.add(id);
  }
  const ids = Array.from(projectOf.keys()).filter((id) => !archived.has(id)).sort((a, b) => a - b);
  const base: SdrCampaignsPayload = {
    channel: "linkedin",
    campaigns: [],
    projects: me.projects.map((p) => ({ id: p.id, name: p.clientName })),
    range: { days, sent: 0, s2: 0, s3: 0, s4: 0, s5: 0, series: emptySeries(days) },
    rangeByCampaign: {},
    top: [],
    configured: heyreachConfigured(),
  };
  if (!ids.length || !heyreachConfigured()) return base;

  const cached = await getCachedResponse<LiSnapshot>(`${sdrLinkedInCachePrefix(me.email)}${ids.join(",")}`, {
    ttlMs: 5 * 60_000,
    staleMs: 24 * 60 * 60_000,
    deadlineMs: 2500,
    coldFallback: { campaigns: [] },
    compute: () => computeLinkedIn(ids),
  });
  const snap = cached.data;
  const series = base.range.series;
  const seriesBy = new Map(series.map((p) => [p.date, p]));
  const today = isoDay(new Date());
  const cards: SdrCampaignCard[] = [];
  const st = { crSent: 0, crAccepted: 0, msgSent: 0, msgReplies: 0, inmailSent: 0, inmailReplies: 0 };
  const flow = { leads: 0, crSent: 0, crAccepted: 0, msgSent: 0, msgReplies: 0 };
  for (const c of snap.campaigns || []) {
    if (!ids.includes(c.id)) continue;
    flow.leads += c.totalUsers;
    const life = { sent: 0, accepted: 0, replies: 0, interested: 0 };
    const r = { sent: 0, s2: 0, s3: 0, s4: 0, s5: 0 };
    let lastDay = "";
    let lastCount = 0;
    for (const d of c.days || []) {
      life.sent += d.sent; life.accepted += d.accepted; life.replies += d.replies; life.interested += d.interested;
      flow.crSent += d.sent; flow.crAccepted += d.accepted; flow.msgSent += d.msgSent || 0; flow.msgReplies += d.msgReplies || 0;
      if (d.sent > 0 && d.date >= lastDay) { lastDay = d.date; lastCount = d.sent; }
      const p = seriesBy.get(d.date);
      if (!p) continue;
      p.a += d.sent; p.b += d.accepted; p.c += d.replies; p.d += d.interested;
      r.sent += d.sent; r.s2 += d.accepted; r.s3 += d.replies; r.s4 += d.interested;
      st.crSent += d.sent; st.crAccepted += d.accepted;
      st.msgSent += d.msgSent || 0; st.msgReplies += d.msgReplies || 0;
      st.inmailSent += d.inmailSent || 0; st.inmailReplies += d.inmailReplies || 0;
    }
    const id = `li-${c.id}`;
    base.rangeByCampaign[id] = r;
    const projectId = projectOf.get(c.id) || "";
    const status = liStatus(c.status);
    const started = c.startedAt ? new Date(c.startedAt).toISOString() : "";
    cards.push({
      id,
      channel: "linkedin",
      name: c.name || `LinkedIn campaign ${c.id}`,
      status,
      startedAt: started,
      updatedAt: lastDay ? `${lastDay}T12:00:00.000Z` : started,
      target: c.totalUsers,
      sent: life.sent,
      s3: life.accepted,
      s4: life.replies,
      s5: life.interested,
      opened: 0,
      description: clientBy.get(projectId) ? `LinkedIn outreach for ${clientBy.get(projectId)}.` : "",
      tags: [],
      owners: c.owners.length ? c.owners : [me.name],
      lastActivityAt: lastDay ? (lastDay === today ? new Date().toISOString() : `${lastDay}T12:00:00.000Z`) : started,
      lastActivityCount: lastDay === today ? lastCount : 0,
      projectId,
      clientName: clientBy.get(projectId) || "",
      heyreachId: c.id,
      demo: false,
    });
  }
  const sum = (k: "a" | "b" | "c" | "d") => series.reduce((acc, p) => acc + p[k], 0);
  base.campaigns = cards;
  base.range = { ...base.range, sent: sum("a"), s2: sum("b"), s3: sum("c"), s4: sum("d") };
  const step = (key: string, label: string, v: Partial<SdrStepStat>): SdrStepStat => ({ key, label, sent: 0, opened: 0, accepted: 0, replied: 0, bounced: 0, ...v });
  base.steps = [
    step("connection", "Connection request", { sent: st.crSent, accepted: st.crAccepted }),
    step("message", "Message", { sent: st.msgSent, replied: st.msgReplies }),
    step("inmail", "InMail", { sent: st.inmailSent, replied: st.inmailReplies }),
  ].filter((s) => s.sent > 0 || s.accepted > 0 || s.replied > 0);
  base.flow = flow;
  base.warming = cached.warming && (snap.campaigns || []).length === 0;
  base.fetchedAt = cached.fetchedAt;
  return base;
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const me = await sdrIdentity(actor);
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const channel = req.nextUrl.searchParams.get("channel") === "linkedin" ? "linkedin" : "email";
  const days = [7, 30, 90].includes(Number(req.nextUrl.searchParams.get("days"))) ? Number(req.nextUrl.searchParams.get("days")) : 30;
  await connectDB();
  const payload = channel === "linkedin" ? await linkedInPayload(me, days) : await emailPayload(me, days);
  return NextResponse.json(payload, { headers: { "Cache-Control": "private, no-store" } });
}
