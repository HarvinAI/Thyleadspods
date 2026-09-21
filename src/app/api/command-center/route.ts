import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import AccountNews from "@/lib/models/account-news";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ClientCampaign from "@/lib/models/client-campaign";
import { enterpriseActor } from "@/lib/enterprise";
import { countsAsAchieved } from "@/lib/client-data";
import { getCalendarEvents } from "@/lib/google-calendar";
import { dayKey, dayKeyToDate, daysInRange, rangeLabel, shiftDay, todayKey } from "@/lib/day-key";
import {
  comparisonLabel,
  DEFAULT_PRESET,
  formatInrCompact,
  previousRange,
  resolveRange,
  sanitizeRange,
  type AeFeedback,
  type AttentionItem,
  type CampaignHealth,
  type CommandCenterPayload,
  type DateRange,
  type Delta,
  type FunnelStage,
  type Kpi,
  type RangePreset,
  type ScheduleItem,
} from "@/lib/command-center";

/**
 * Everything the Command Center shows, computed once, on the server.
 *
 * The screen asks one question — "how is my team doing in this window, against the window
 * before it?" — and answering it needs meetings, campaign reach, accounts, buyer signals
 * and the calendar. Doing that in the browser would mean five round trips and a different
 * answer per card; doing it here means the KPI row, the funnel and the alerts are all
 * derived from the same rows in the same pass, so they cannot disagree.
 *
 * Everything is read from Mongo. No provider is called on this path — a live Smartlead
 * call inside a request handler is what froze the whole app for a minute at a time — the
 * campaign numbers come from the snapshots the worker keeps up to date. The one network
 * call is Google Calendar, which is optional, raced against a short timeout, and degrades
 * to "today's booked meetings" when it is slow or not connected.
 */

export const dynamic = "force-dynamic";

type MeetingRow = {
  projectId: string;
  id: string;
  meetingDate?: string;
  meetingTime?: string;
  meetingStatus?: string;
  contractAmount?: number;
  companyName?: string;
  contactName?: string;
  contactTitle?: string;
  salesRep?: string;
  geo?: string;
  clientName?: string;
  meetingLink?: string;
  assignedAe?: string;
  assignedAeName?: string;
  remarks?: string;
};

type Keyed = MeetingRow & { key: string };

/** A meeting that fell over. Counted separately because a rise here is bad news. */
const LOST_STATUSES = new Set(["notInterested", "dealLost", "noShow"]);

/**
 * A meeting that survived the AE.
 *
 * Two ways to earn it. The explicit one is a status past the meeting itself — an
 * opportunity, a contract, a won deal, a completed signup. The implicit one is a meeting
 * that happened and is sitting with a named AE: the SDR handed it over and the AE kept
 * it. Teams that do not use the later statuses still get a number that means something,
 * and teams that do get the stricter one automatically.
 */
const QUALIFIED_STATUSES = new Set([
  "opportunity", "contractSent", "dealWon", "signupCompleted", "firstTransactionDone", "postMeetingFollowups",
]);

const BUYING_SIGNALS = new Set(["funding", "hiring", "scaling", "acquisition"]);

function inRange(key: string, r: DateRange): boolean {
  return !!key && key >= r.from && key <= r.to;
}

function delta(now: number, before: number, unit: "count" | "percent" | "points", inverse = false): Delta {
  const diff = Math.round(now - before);
  if (!Number.isFinite(diff) || diff === 0) return { value: 0, dir: "flat", unit, inverse };
  return { value: Math.abs(diff), dir: diff > 0 ? "up" : "down", unit, inverse };
}

/** A percentage-point change, for the cards that are themselves percentages. */
function pointDelta(now: number, before: number): Delta {
  return delta(now, before, "points");
}

/** A relative change, for the cards whose value is money rather than a count. */
function percentDelta(now: number, before: number): Delta {
  if (before <= 0) return now > 0 ? { value: 100, dir: "up", unit: "percent" } : null;
  return delta(Math.round(((now - before) / before) * 100), 0, "percent");
}

function pct(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 100);
}

function minutesOfDay(raw: string | undefined): number {
  const s = String(raw || "").trim().toUpperCase();
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/);
  if (!m) return 24 * 60;
  let h = Number(m[1]) || 0;
  const mins = Number(m[2] || 0);
  if (m[3] === "PM" && h < 12) h += 12;
  if (m[3] === "AM" && h === 12) h = 0;
  return h * 60 + mins;
}

function clockLabel(mins: number): string {
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} ${ampm}`;
}

/**
 * A month's target, scaled to the days the range actually covers.
 *
 * Targets are set per month and looked at per week, so the two have to be reconciled
 * somewhere. Counting calendar days rather than working days keeps it predictable: a
 * seven-day window is always a seventh of a 30-day month, whichever days it lands on.
 */
function proratedTarget(monthly: number, range: DateRange): number {
  if (!monthly || monthly <= 0) return 0;
  let total = 0;
  let cursor = range.from;
  while (cursor <= range.to) {
    const d = dayKeyToDate(cursor);
    const year = d.getFullYear();
    const month = d.getMonth();
    const lastOfMonth = new Date(year, month + 1, 0).getDate();
    const monthEndKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(lastOfMonth).padStart(2, "0")}`;
    const sliceEnd = monthEndKey < range.to ? monthEndKey : range.to;
    total += (monthly * daysInRange(cursor, sliceEnd)) / lastOfMonth;
    cursor = shiftDay(sliceEnd, 1);
  }
  return total;
}

/** Every day in the range, in order — the x-axis every sparkline is drawn against. */
function daysOf(range: DateRange): string[] {
  const out: string[] = [];
  let cursor = range.from;
  // Guarded rather than while(true): a malformed range must not spin the request.
  for (let i = 0; i < 400 && cursor <= range.to; i++) {
    out.push(cursor);
    cursor = shiftDay(cursor, 1);
  }
  return out;
}

type Reach = { sent: number; replied: number };

function sumReach(dailyReach: unknown, range: DateRange): Reach {
  const out: Reach = { sent: 0, replied: 0 };
  if (!Array.isArray(dailyReach)) return out;
  for (const raw of dailyReach as Array<Record<string, unknown>>) {
    const key = dayKey(String(raw?.date || ""));
    if (!inRange(key, range)) continue;
    out.sent += Number(raw?.sent) || 0;
    out.replied += Number(raw?.replied) || 0;
  }
  return out;
}

type Bucket = {
  booked: number;
  held: number;
  qualified: number;
  lost: number;
  noShow: number;
  pipelineAmount: number;
};

function emptyBucket(): Bucket {
  return { booked: 0, held: 0, qualified: 0, lost: 0, noShow: 0, pipelineAmount: 0 };
}

function addToBucket(b: Bucket, row: Keyed): void {
  const status = String(row.meetingStatus || "");
  // A pipeline row is an account still being qualified — nothing was booked, so it is
  // not a meeting and must not inflate the booked count.
  if (status === "pipeline") return;
  b.booked += 1;
  const held = countsAsAchieved(status, row.clientName, row.projectId);
  if (held) b.held += 1;
  if (QUALIFIED_STATUSES.has(status) || (held && String(row.assignedAe || "").trim())) b.qualified += 1;
  if (LOST_STATUSES.has(status)) b.lost += 1;
  if (status === "noShow") b.noShow += 1;
  if (!LOST_STATUSES.has(status)) b.pipelineAmount += Number(row.contractAmount) || 0;
}

function bucketFor(rows: Keyed[], range: DateRange): Bucket {
  const b = emptyBucket();
  for (const r of rows) if (inRange(r.key, range)) addToBucket(b, r);
  return b;
}

export async function GET(req: NextRequest) {
  const actorEmail = (req.nextUrl.searchParams.get("actor") || "").trim().toLowerCase();
  if (!actorEmail) return NextResponse.json({ error: "actor required" }, { status: 400 });

  const ent = await enterpriseActor(actorEmail);
  // The Command Center is the head of sales' screen: it reports on everybody. An SDR or
  // an AE asking for it is asking for their colleagues' numbers.
  if (!ent || ent.entRole !== "ent_admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const presetParam = (sp.get("preset") || "") as RangePreset;
  const custom = sanitizeRange(sp.get("from") || "", sp.get("to") || "");
  const preset: RangePreset = custom ? "custom" : (presetParam || DEFAULT_PRESET);
  const range: DateRange = custom || resolveRange(preset);
  const prev = previousRange(range);
  const today = todayKey();

  await connectDB();

  const [projectDocs, memberDocs] = await Promise.all([
    Project.find({ companyId: ent.companyId })
      .select("id clientName clientId monthlyTargetInternal weeklyTargetExternal sdrEmail archived")
      .lean<Array<{ id: string; clientName?: string; clientId?: string; monthlyTargetInternal?: number; weeklyTargetExternal?: number; sdrEmail?: string; archived?: boolean }>>(),
    UserModel.find({ companyId: ent.companyId, accountType: "enterprise" })
      .select("email name entRole region monthlyTarget createdAt status calendarRefreshToken")
      .lean<Array<{ email: string; name?: string; entRole?: string; region?: string; monthlyTarget?: number; createdAt?: Date; status?: string }>>(),
  ]);

  const headEmails = new Set(
    memberDocs.filter((m) => m.entRole === "ent_admin").map((m) => String(m.email || "").toLowerCase()),
  );
  // The head runs the team; they are not a territory in it. Their own project row (older
  // signups have one) carries meetings, so it stays in the meeting scope and out of the
  // headcount.
  const allProjectIds = projectDocs.map((p) => String(p.id)).filter(Boolean);
  const sdrProjects = projectDocs.filter((p) => !headEmails.has(String(p.sdrEmail || "").toLowerCase()) && !p.archived);

  // --- Meetings -------------------------------------------------------------------
  // Pull the union of both windows plus today (the schedule needs today even when the
  // range is last month). ISO dates are filtered in the query; hand-typed ones from an
  // imported sheet cannot be, so they come back and are normalised here.
  const windowFrom = [prev.from, range.from, today].sort()[0];
  const windowTo = [prev.to, range.to, today].sort().slice(-1)[0];
  const meetingDocs = await ClientDetail.find({
    projectId: { $in: allProjectIds },
    $or: [
      { meetingDate: { $gte: windowFrom, $lte: windowTo } },
      { meetingDate: { $not: /^\d{4}-\d{2}-\d{2}$/ } },
    ],
  })
    .select("projectId id meetingDate meetingTime meetingStatus contractAmount companyName contactName contactTitle salesRep geo clientName meetingLink assignedAe assignedAeName remarks")
    .limit(20000)
    .lean<MeetingRow[]>();

  const rows: Keyed[] = meetingDocs.map((r) => ({ ...r, key: dayKey(r.meetingDate) }));
  const projectById = new Map(projectDocs.map((p) => [String(p.id), p]));
  const now = bucketFor(rows, range);
  const before = bucketFor(rows, prev);

  // --- Targets --------------------------------------------------------------------
  const targetNow = sdrProjects.reduce((s, p) => s + proratedTarget(Number(p.monthlyTargetInternal) || 0, range), 0);
  const targetPrev = sdrProjects.reduce((s, p) => s + proratedTarget(Number(p.monthlyTargetInternal) || 0, prev), 0);
  const attainNow = targetNow > 0 ? Math.round((now.held / targetNow) * 100) : 0;
  const attainPrev = targetPrev > 0 ? Math.round((before.held / targetPrev) * 100) : 0;

  const sdrCountNow = sdrProjects.length;
  const joinedInRange = memberDocs.filter((m) => {
    if (m.entRole !== "sdr") return false;
    const k = m.createdAt ? dayKey(new Date(m.createdAt).toISOString().slice(0, 10)) : "";
    return inRange(k, range);
  }).length;

  // --- Campaign reach (from the worker's snapshots, never from the provider) --------
  const [snapshots, campaignDocs] = await Promise.all([
    CampaignSnapshot.find({ projectId: { $in: allProjectIds } })
      .select("localId projectId dailyReach analytics uniqueReplies positiveReplies")
      .limit(500)
      .lean<Array<{ localId?: string; projectId?: string; dailyReach?: unknown; analytics?: Record<string, unknown> | null; uniqueReplies?: number; positiveReplies?: number }>>(),
    ClientCampaign.find({ projectId: { $in: allProjectIds } })
      .select("id name projectId archived owner status")
      .limit(500)
      .lean<Array<{ id?: string; name?: string; projectId?: string; archived?: boolean; owner?: string; status?: string }>>(),
  ]);
  const campaignMeta = new Map(campaignDocs.map((c) => [String(c.id || ""), c]));

  const reachNow: Reach = { sent: 0, replied: 0 };
  const reachPrev: Reach = { sent: 0, replied: 0 };
  const perCampaign: Array<{
    id: string; name: string; owner: string; projectId: string; now: Reach; prev: Reach;
    lifetimeSent: number; opens: number; bounces: number; unsubs: number; positive: number; replies: number;
  }> = [];
  for (const snap of snapshots) {
    const a = sumReach(snap.dailyReach, range);
    const b = sumReach(snap.dailyReach, prev);
    reachNow.sent += a.sent; reachNow.replied += a.replied;
    reachPrev.sent += b.sent; reachPrev.replied += b.replied;
    const id = String(snap.localId || "");
    const meta = campaignMeta.get(id);
    const an = (snap.analytics || {}) as Record<string, unknown>;
    const num = (k: string) => Number(an[k]) || 0;
    perCampaign.push({
      id,
      name: String(meta?.name || "Campaign"),
      owner: String(meta?.owner || ""),
      projectId: String(snap.projectId || ""),
      now: a,
      prev: b,
      // Sends and replies are windowed from dailyReach; the quality counters below are
      // lifetime — Smartlead reports them as totals and the UI labels them that way.
      lifetimeSent: num("sent_count"),
      opens: num("open_count"),
      bounces: num("bounce_count"),
      unsubs: num("unsubscribed_count"),
      positive: Number(snap.positiveReplies) || 0,
      replies: Number(snap.uniqueReplies) || num("reply_count"),
    });
  }

  // --- Accounts, leads and buyer signals -------------------------------------------
  const dateFrom = dayKeyToDate(range.from);
  const dateTo = new Date(dayKeyToDate(range.to).getTime() + 86_400_000 - 1);
  const prevFrom = dayKeyToDate(prev.from);
  const prevTo = new Date(dayKeyToDate(prev.to).getTime() + 86_400_000 - 1);

  const [accountsNow, accountsPrev, leadsNow, leadsPrev, anyLeadLinks, unassignedAccounts, newsDocs] = await Promise.all([
    ProjectAccount.countDocuments({ projectId: { $in: allProjectIds }, importedAt: { $gte: dateFrom, $lte: dateTo } }),
    ProjectAccount.countDocuments({ projectId: { $in: allProjectIds }, importedAt: { $gte: prevFrom, $lte: prevTo } }),
    AccountLeadLink.countDocuments({ projectId: { $in: allProjectIds }, createdAt: { $gte: dateFrom, $lte: dateTo } }),
    AccountLeadLink.countDocuments({ projectId: { $in: allProjectIds }, createdAt: { $gte: prevFrom, $lte: prevTo } }),
    AccountLeadLink.exists({ projectId: { $in: allProjectIds } }),
    ProjectAccount.countDocuments({ projectId: { $in: allProjectIds }, verified: true, dnc: { $ne: true }, junk: { $ne: true }, campaignIds: { $size: 0 } }),
    AccountNews.find({ projectId: { $in: allProjectIds } })
      .select("domain company items")
      .limit(3000)
      .lean<Array<{ domain?: string; company?: string; items?: Array<{ category?: string; publishedAt?: string }> }>>(),
  ]);

  const SIGNAL_WINDOW_DAYS = 30;
  const signalCutoff = Date.now() - SIGNAL_WINDOW_DAYS * 86_400_000;
  const signalCounts: Record<string, number> = { funding: 0, hiring: 0, expansion: 0 };
  let highIntent = 0;
  for (const doc of newsDocs) {
    const fresh = (doc.items || []).filter((it) => {
      const t = Date.parse(String(it?.publishedAt || ""));
      return Number.isFinite(t) && t >= signalCutoff && BUYING_SIGNALS.has(String(it?.category || ""));
    });
    if (fresh.length === 0) continue;
    highIntent += 1;
    const cats = new Set(fresh.map((it) => String(it.category)));
    if (cats.has("funding")) signalCounts.funding += 1;
    if (cats.has("hiring")) signalCounts.hiring += 1;
    if (cats.has("scaling") || cats.has("acquisition")) signalCounts.expansion += 1;
  }

  // --- Campaign health, and why ------------------------------------------------------
  //
  // A campaign is judged on what it did in THIS window (sends and replies, from the daily
  // series) and on the quality counters that only exist as lifetime totals (bounces,
  // opens, unsubscribes). Each failing test contributes the sentence that explains it, so
  // the row says what to go and fix rather than "underperforming".
  //
  // How much of the range has actually happened matters: on a Monday morning "this week"
  // is one day old, and calling every campaign idle because it has not sent yet today is
  // a false alarm dressed as a diagnosis.
  const elapsedDays = daysInRange(range.from, range.to < today ? range.to : today);
  const campaigns: CampaignHealth[] = perCampaign
    // A campaign that has never sent anything is a draft, not a performance problem.
    .filter((c) => c.lifetimeSent > 0 || c.now.sent > 0 || c.prev.sent > 0)
    .map((c) => {
    const replyRate = pct(c.now.replied, c.now.sent);
    const prevReplyRate = c.prev.sent >= 50 ? pct(c.prev.replied, c.prev.sent) : null;
    const bounceRate = pct(c.bounces, c.lifetimeSent);
    const openRate = pct(c.opens, c.lifetimeSent);
    const unsubRate = pct(c.unsubs, c.lifetimeSent);
    const reasons: string[] = [];
    let status: CampaignHealth["status"] = "healthy";

    // Stalled means it WAS sending and stopped, judged only once the period is old
    // enough for the silence to mean something.
    if (c.now.sent === 0 && c.prev.sent > 0 && elapsedDays >= 3) {
      reasons.push("Sending has stopped — nothing went out this period");
      status = "warning";
    }
    if (c.now.sent >= 200 && c.now.replied === 0) {
      reasons.push(`No replies from ${c.now.sent.toLocaleString()} sends`);
      status = "critical";
    }
    if (prevReplyRate !== null && prevReplyRate > 0 && c.now.sent >= 200) {
      const drop = Math.round(((prevReplyRate - replyRate) / prevReplyRate) * 100);
      if (drop >= 30) {
        reasons.push(`Reply rate down ${drop}% — ${prevReplyRate}% to ${replyRate}%`);
        status = "critical";
      }
    }
    if (bounceRate >= 3) {
      reasons.push(`${bounceRate}% bounce rate — list quality or sender reputation`);
      status = bounceRate >= 5 ? "critical" : status === "critical" ? status : "warning";
    }
    // Opens are only evidence when the campaign tracks them at all; a plain-text
    // campaign reports zero opens by design and is not therefore undeliverable.
    if (c.opens > 0 && openRate < 25 && c.lifetimeSent >= 200) {
      reasons.push(`${openRate}% open rate — subject lines or deliverability`);
      if (status === "healthy") status = "warning";
    }
    if (unsubRate >= 1) {
      reasons.push(`${unsubRate}% unsubscribing — targeting or message fit`);
      if (status === "healthy") status = "warning";
    }
    if (c.replies >= 10 && pct(c.positive, c.replies) < 20) {
      reasons.push(`Only ${pct(c.positive, c.replies)}% of replies are positive`);
      if (status === "healthy") status = "warning";
    }

    return {
      id: c.id,
      name: c.name,
      owner: c.owner,
      status,
      sent: c.now.sent,
      replied: c.now.replied,
      replyRate,
      prevReplyRate,
      lifetimeSent: c.lifetimeSent,
      lifetimeReplyRate: pct(c.replies, c.lifetimeSent),
      windowed: c.now.sent > 0,
      bounceRate,
      openRate,
      positive: c.positive,
      reasons,
      href: c.projectId ? `/client/${c.projectId}?tab=campaigns` : "/campaigns",
    };
  });

  const RANK: Record<CampaignHealth["status"], number> = { critical: 0, warning: 1, healthy: 2 };
  campaigns.sort((a, b) => RANK[a.status] - RANK[b.status] || b.sent - a.sent);

  // --- What the AEs sent back ----------------------------------------------------------
  //
  // A rejection is a meeting that was HANDED to an AE and came back negative: the AE
  // worked it and it did not qualify. A negative meeting nobody was ever assigned to is
  // the SDR closing out their own row, which is a different fact and counted separately.
  const rejectedRows = rows.filter(
    (r) => inRange(r.key, range)
      && String(r.assignedAe || "").trim()
      && ["notInterested", "dealLost"].includes(String(r.meetingStatus || "")),
  );
  const selfDisqualified = rows.filter(
    (r) => inRange(r.key, range)
      && !String(r.assignedAe || "").trim()
      && ["notInterested", "dealLost"].includes(String(r.meetingStatus || "")),
  ).length;
  const reasonTally = new Map<string, number>();
  for (const r of rejectedRows) {
    const reason = String(r.remarks || "").trim();
    if (reason) reasonTally.set(reason, (reasonTally.get(reason) || 0) + 1);
  }
  const topReason = Array.from(reasonTally.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  const ae: AeFeedback = {
    rejected: rejectedRows.length,
    held: now.held,
    rate: pct(rejectedRows.length, now.held + rejectedRows.length),
    selfDisqualified,
    noShows: now.noShow,
    topReason,
    items: rejectedRows
      .slice()
      .sort((a, b) => b.key.localeCompare(a.key))
      .slice(0, 6)
      .map((r) => ({
        id: `${r.projectId}-${r.id}`,
        company: String(r.companyName || r.contactName || "—"),
        sdr: String(r.salesRep || projectById.get(r.projectId)?.clientName || ""),
        ae: String(r.assignedAeName || r.assignedAe || ""),
        reason: String(r.remarks || "").trim(),
        date: r.key,
        href: `/client/${r.projectId}?tab=meetings`,
      })),
  };

  // --- KPI row ---------------------------------------------------------------------
  const showRate = pct(now.held, now.booked);
  const qualRate = pct(now.qualified, now.held);
  const qualRatePrev = pct(before.qualified, before.held);
  const hasMoney = now.pipelineAmount > 0 || before.pipelineAmount > 0;

  // One point per day, so each headline number carries the shape of how it got there.
  const days = daysOf(range);
  const bookedByDay = new Map<string, number>();
  const heldByDay = new Map<string, number>();
  const amountByDay = new Map<string, number>();
  for (const r of rows) {
    if (!inRange(r.key, range)) continue;
    const status = String(r.meetingStatus || "");
    if (status === "pipeline") continue;
    bookedByDay.set(r.key, (bookedByDay.get(r.key) || 0) + 1);
    if (countsAsAchieved(status, r.clientName, r.projectId)) {
      heldByDay.set(r.key, (heldByDay.get(r.key) || 0) + 1);
    }
    if (!LOST_STATUSES.has(status)) {
      amountByDay.set(r.key, (amountByDay.get(r.key) || 0) + (Number(r.contractAmount) || 0));
    }
  }
  const repliedByDay = new Map<string, number>();
  for (const snap of snapshots) {
    if (!Array.isArray(snap.dailyReach)) continue;
    for (const raw of snap.dailyReach as Array<Record<string, unknown>>) {
      const k = dayKey(String(raw?.date || ""));
      if (!inRange(k, range)) continue;
      repliedByDay.set(k, (repliedByDay.get(k) || 0) + (Number(raw?.replied) || 0));
    }
  }
  const series = (m: Map<string, number>) => days.map((d) => m.get(d) || 0);
  // Attainment climbs through the range rather than bouncing day to day: it is a
  // cumulative race against a target, and drawing it per-day would say nothing.
  const heldSeries = series(heldByDay);
  const attainmentSpark = heldSeries.map((_, i) => {
    const run = heldSeries.slice(0, i + 1).reduce((a, b) => a + b, 0);
    const share = targetNow > 0 ? (targetNow * (i + 1)) / days.length : 0;
    return share > 0 ? Math.round((run / share) * 100) : 0;
  });

  const kpis: Kpi[] = [
    {
      key: "sdrs",
      label: "Total SDRs",
      display: String(sdrCountNow),
      sub: `${new Set(sdrProjects.map((p) => (p.clientId || "").trim()).filter(Boolean)).size} territories`,
      delta: joinedInRange > 0 ? { value: joinedInRange, dir: "up", unit: "count" } : null,
      hint: "Active SDR workspaces in this company",
      href: "/members",
      spark: [],
    },
    {
      key: "attainment",
      label: "Goal Attainment",
      display: `${attainNow}%`,
      sub: `${now.held} of ${Math.round(targetNow)} target`,
      delta: pointDelta(attainNow, attainPrev),
      hint: "Meetings held against the monthly target, scaled to the days in this range",
      href: "/reports",
      spark: attainmentSpark,
    },
    {
      key: "booked",
      label: "Meetings Booked",
      display: String(now.booked),
      sub: `${sdrCountNow > 0 ? (now.booked / sdrCountNow).toFixed(1) : "0"} per SDR`,
      delta: delta(now.booked, before.booked, "count"),
      hint: "Meetings dated inside this range, pipeline rows excluded",
      href: "/master-meetings",
      spark: series(bookedByDay),
    },
    {
      key: "held",
      label: "Meetings Held",
      display: String(now.held),
      sub: `${showRate}% show rate`,
      delta: delta(now.held, before.held, "count"),
      hint: "Meetings that actually happened",
      href: "/master-meetings",
      spark: heldSeries,
    },
    {
      key: "qualified",
      label: "AE Qualified",
      display: `${qualRate}%`,
      sub: `${now.qualified} of ${now.held} held`,
      delta: pointDelta(qualRate, qualRatePrev),
      hint: "Held meetings an AE took on, or that moved to an opportunity or beyond",
      href: "/master-meetings",
      spark: [],
    },
    hasMoney
      ? {
          key: "pipeline",
          label: "Pipeline Created",
          display: formatInrCompact(now.pipelineAmount),
          sub: "deal value added",
          delta: percentDelta(now.pipelineAmount, before.pipelineAmount),
          hint: "Sum of deal values on meetings in this range, lost ones excluded",
          href: "/reports",
          spark: series(amountByDay),
        }
      : {
          key: "pipeline",
          label: "Replies",
          display: String(reachNow.replied),
          sub: `${pct(reachNow.replied, reachNow.sent)}% reply rate`,
          delta: delta(reachNow.replied, reachPrev.replied, "count"),
          hint: "Replies across every campaign in this range — shown here until deal values are recorded",
          href: "/campaigns",
          spark: series(repliedByDay),
        },
  ];

  // --- Funnel -----------------------------------------------------------------------
  const funnel: FunnelStage[] = [];
  const pushStage = (key: string, label: string, value: number, prevValue: number, above: number | null) => {
    funnel.push({
      key,
      label,
      value,
      conversion: above === null ? null : pct(value, above),
      delta: delta(value, prevValue, "count"),
    });
  };
  pushStage("accounts", "Accounts Added", accountsNow, accountsPrev, null);
  // No parent for leads: several leads belong to one account, so "214% of accounts
  // added" is not a conversion, it is a ratio wearing a conversion's clothes.
  if (anyLeadLinks) pushStage("leads", "Leads Added", leadsNow, leadsPrev, null);
  pushStage("contacted", "Contacted", reachNow.sent, reachPrev.sent, null);
  pushStage("replied", "Replied", reachNow.replied, reachPrev.replied, reachNow.sent || null);
  pushStage("booked", "Meetings Booked", now.booked, before.booked, reachNow.replied || null);
  pushStage("held", "Meetings Held", now.held, before.held, now.booked || null);
  pushStage("qualified", "Qualified by AE", now.qualified, before.qualified, now.held || null);

  // --- The one line worth reading first ----------------------------------------------
  const movers: Array<{ headline: string; detail: string; change: number; dir: "up" | "down" }> = [];
  const relative = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : a > 0 ? 100 : 0);
  if (hasMoney && (now.pipelineAmount > 0 || before.pipelineAmount > 0)) {
    const c = relative(now.pipelineAmount, before.pipelineAmount);
    movers.push({
      headline: `${c >= 0 ? "+" : ""}${c}% pipeline created this period`,
      detail: `${formatInrCompact(now.pipelineAmount)} added against ${formatInrCompact(before.pipelineAmount)} in the period before.`,
      change: Math.abs(c),
      dir: c >= 0 ? "up" : "down",
    });
  }
  if (now.held > 0 || before.held > 0) {
    const c = relative(now.held, before.held);
    movers.push({
      headline: `${c >= 0 ? "+" : ""}${c}% meetings held this period`,
      detail: `${now.held} held from ${now.booked} booked (${showRate}% show rate), against ${before.held} last period.`,
      change: Math.abs(c),
      dir: c >= 0 ? "up" : "down",
    });
  }
  if (reachNow.sent > 0 || reachPrev.sent > 0) {
    const rateNow = pct(reachNow.replied, reachNow.sent);
    const ratePrev = pct(reachPrev.replied, reachPrev.sent);
    const c = rateNow - ratePrev;
    movers.push({
      headline: `Reply rate ${c >= 0 ? "up" : "down"} ${Math.abs(c)} points`,
      detail: `${reachNow.replied.toLocaleString()} replies from ${reachNow.sent.toLocaleString()} sends (${rateNow}%), against ${ratePrev}% last period.`,
      change: Math.abs(c) * 3,
      dir: c >= 0 ? "up" : "down",
    });
  }
  movers.sort((a, b) => b.change - a.change);
  const insight = movers[0] ? { headline: movers[0].headline, detail: movers[0].detail, dir: movers[0].dir } : null;

  // --- Needs your attention -----------------------------------------------------------
  const attention: AttentionItem[] = [];

  // Per-SDR, so the alerts can name the person rather than the team.
  const perSdr = sdrProjects.map((p) => {
    const mine = rows.filter((r) => r.projectId === p.id);
    const a = bucketFor(mine, range);
    const b = bucketFor(mine, prev);
    const target = proratedTarget(Number(p.monthlyTargetInternal) || 0, range);
    return {
      id: String(p.id),
      name: String(p.clientName || p.id),
      region: String(p.clientId || ""),
      now: a,
      prev: b,
      target,
      pace: target > 0 ? Math.round((a.held / target) * 100) : null,
    };
  });

  for (const s of perSdr) {
    // A show rate that drops while the volume holds up is the earliest sign that the
    // meetings being booked are not real ones.
    if (s.now.booked >= 4 && s.prev.booked >= 4) {
      const rNow = pct(s.now.held, s.now.booked);
      const rPrev = pct(s.prev.held, s.prev.booked);
      if (rPrev - rNow >= 15) {
        attention.push({
          id: `quality-${s.id}`,
          tone: "rose",
          icon: "person",
          title: `${s.name} — meeting quality declining`,
          detail: `Show rate fell from ${rPrev}% to ${rNow}% on ${s.now.booked} meetings booked.`,
          action: { label: "Review Meetings", href: `/client/${s.id}?tab=meetings` },
          severity: 90 + (rPrev - rNow),
        });
      }
    }
  }

  const behind = perSdr.filter((s) => s.pace !== null && s.pace < 50 && s.target >= 1);
  if (behind.length > 0) {
    attention.push({
      id: "behind-target",
      tone: "amber",
      icon: "workload",
      title: `${behind.length} SDR${behind.length === 1 ? "" : "s"} behind on targets`,
      detail: "Against the target for the days elapsed in this range.",
      facts: behind.slice(0, 5).map((s) => `${s.name} — ${s.pace}% of pace`),
      action: { label: "View Workload", href: "/members" },
      severity: 80,
    });
  }

  // The campaign summary lives here rather than in a panel of its own: the head of sales
  // only needs to know about a campaign when something is wrong with it, and that is what
  // this list is for. Two at most — the third is a report, not an alert.
  const troubled = campaigns.filter((c) => c.reasons.length > 0).slice(0, 2);
  for (const c of troubled) {
    const windowNote = c.windowed ? "" : " (all time)";
    attention.push({
      id: `campaign-${c.id}`,
      tone: c.status === "critical" ? "rose" : "amber",
      icon: "campaign",
      // The campaign's own name leads: "Campaign: <long name> underperforming" wrapped to
      // three lines in a third-width card and buried the name it was about.
      title: c.name,
      detail: [
        "Underperforming",
        `${campaigns.filter((x) => x.reasons.length > 0).length} of ${campaigns.length} campaigns need attention`,
        c.owner,
      ].filter(Boolean).join(" · "),
      meta: [
        `${(c.windowed ? c.sent : c.lifetimeSent).toLocaleString()} sent${windowNote}`,
        `${c.windowed ? c.replyRate : c.lifetimeReplyRate}% reply${windowNote}`,
        `${c.bounceRate}% bounce (all time)`,
      ].join(" · "),
      facts: c.reasons,
      action: { label: "Investigate", href: c.href },
      severity: c.status === "critical" ? 85 : 62,
    });
  }

  if (ae.rejected > 0) {
    attention.push({
      id: "ae-rejections",
      tone: "rose",
      icon: "person",
      title: `${ae.rejected} meeting${ae.rejected === 1 ? "" : "s"} rejected by AEs`,
      detail: ae.topReason ? `Top reason: ${ae.topReason}` : "Handed over, worked, and turned down.",
      meta: [
        `${ae.rate}% of handovers`,
        `${ae.selfDisqualified} closed out before an AE`,
        `${ae.noShows} no-show${ae.noShows === 1 ? "" : "s"}`,
      ].join(" · "),
      facts: ae.items.slice(0, 4).map((i) => [i.company, i.ae && `→ ${i.ae}`].filter(Boolean).join(" ")),
      action: { label: "View Feedback", href: "/master-meetings" },
      severity: 75 + ae.rejected,
    });
  }

  const needsAe = rows.filter(
    (r) => r.key >= today && String(r.meetingStatus || "") === "scheduled" && !String(r.assignedAe || "").trim(),
  );
  if (needsAe.length > 0) {
    attention.push({
      id: "unassigned-meetings",
      tone: "blue",
      icon: "calendar",
      title: `${needsAe.length} upcoming meeting${needsAe.length === 1 ? "" : "s"} without an AE`,
      detail: `Next: ${needsAe
        .slice()
        .sort((a, b) => a.key.localeCompare(b.key))
        .slice(0, 2)
        .map((r) => r.companyName || "—")
        .join(", ")}.`,
      action: { label: "Assign Now", href: "/master-meetings" },
      severity: 70,
    });
  }

  // No-shows only: the negative outcomes an AE decided on are reported by the row above,
  // and counting them twice made the panel read as two separate problems.
  if (now.noShow >= 2) {
    attention.push({
      id: "no-shows",
      tone: "amber",
      icon: "calendar",
      title: `${now.noShow} meetings were no-shows`,
      detail: "Prospects who never joined — worth checking confirmations and reminders.",
      action: { label: "View Meetings", href: "/master-meetings" },
      severity: 58 + now.noShow,
    });
  }

  if (unassignedAccounts > 0) {
    attention.push({
      id: "accounts-idle",
      tone: "blue",
      icon: "accounts",
      title: "Verified accounts awaiting a campaign",
      detail: `${unassignedAccounts.toLocaleString()} verified account${unassignedAccounts === 1 ? "" : "s"} not in any campaign yet.`,
      action: { label: "Assign Now", href: "/master-accounts" },
      severity: 50,
    });
  }

  attention.sort((a, b) => b.severity - a.severity);

  // --- Today ---------------------------------------------------------------------------
  const schedule: ScheduleItem[] = rows
    .filter((r) => r.key === today && String(r.meetingStatus || "") !== "pipeline")
    .map((r) => {
      const mins = minutesOfDay(r.meetingTime);
      const rep = String(r.salesRep || projectById.get(r.projectId)?.clientName || "").trim();
      return {
        id: `mtg-${r.projectId}-${r.id}`,
        time: r.meetingTime ? clockLabel(mins) : "—",
        sortKey: String(mins).padStart(4, "0"),
        title: String(r.companyName || r.contactName || "Meeting"),
        sub: [r.contactName, rep].filter(Boolean).join(" · ") || "Meeting",
        kind: "meeting" as const,
        href: `/client/${r.projectId}?tab=meetings`,
      };
    });

  // The head's own calendar, when they have connected one — this is where the stand-ups
  // and the one-to-ones live. Raced against a short timeout: the page must not wait on
  // Google, and a slow answer is the same as no answer here.
  let scheduleNote = schedule.length > 0 ? "Team meetings booked for today" : "Nothing booked for today";
  try {
    const me = await UserModel.findOne({ email: actorEmail }).select("calendarRefreshToken").lean<{ calendarRefreshToken?: string } | null>();
    if (me?.calendarRefreshToken) {
      const startOfDay = dayKeyToDate(today).toISOString();
      const endOfDay = new Date(dayKeyToDate(today).getTime() + 86_399_000).toISOString();
      const events = (await Promise.race([
        getCalendarEvents(me.calendarRefreshToken, startOfDay, endOfDay),
        new Promise((resolve) => setTimeout(() => resolve(null), 3500)),
      ])) as Array<Record<string, unknown>> | null;
      if (Array.isArray(events)) {
        for (const ev of events) {
          const start = (ev.start as { dateTime?: string; date?: string } | undefined) || {};
          const when = start.dateTime ? new Date(start.dateTime) : null;
          const mins = when ? when.getHours() * 60 + when.getMinutes() : 0;
          schedule.push({
            id: `cal-${String(ev.id || Math.random())}`,
            time: when ? clockLabel(mins) : "All day",
            sortKey: String(when ? mins : 0).padStart(4, "0"),
            title: String(ev.summary || "Untitled event"),
            sub: String((ev.hangoutLink ? "Video call" : (ev.location as string) || "Calendar")),
            kind: "event",
            href: String(ev.htmlLink || "#"),
          });
        }
        scheduleNote = "Your calendar and today's team meetings";
      }
    }
  } catch {
    // A calendar that will not answer is not a reason to fail the page.
  }
  schedule.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const payload: CommandCenterPayload = {
    ok: true,
    company: ent.company?.name || "Workspace",
    person: {
      name: ent.name || actorEmail.split("@")[0],
      firstName: (ent.name || actorEmail.split("@")[0]).split(/\s+/)[0],
      email: actorEmail,
      avatarUrl: "",
    },
    range: {
      ...range,
      label: rangeLabel(range.from, range.to),
      preset,
      comparison: comparisonLabel(range),
      prev,
    },
    kpis,
    attention: attention.slice(0, 6),
    funnel,
    insight,
    schedule: schedule.slice(0, 12),
    scheduleNote,
    signals: {
      highIntent,
      rows: [
        { key: "funding", label: "funding signals", count: signalCounts.funding },
        { key: "hiring", label: "hiring signals", count: signalCounts.hiring },
        { key: "expansion", label: "expansion signals", count: signalCounts.expansion },
      ].filter((r) => r.count > 0),
      window: SIGNAL_WINDOW_DAYS,
    },
    generatedAt: new Date().toISOString(),
  };

  return NextResponse.json(payload);
}
