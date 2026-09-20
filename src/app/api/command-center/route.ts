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
  type AttentionItem,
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
    .select("projectId id meetingDate meetingTime meetingStatus contractAmount companyName contactName contactTitle salesRep geo clientName meetingLink assignedAe assignedAeName")
    .limit(20000)
    .lean<MeetingRow[]>();

  const rows: Keyed[] = meetingDocs.map((r) => ({ ...r, key: dayKey(r.meetingDate) }));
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
      .select("localId projectId dailyReach")
      .limit(500)
      .lean<Array<{ localId?: string; projectId?: string; dailyReach?: unknown }>>(),
    ClientCampaign.find({ projectId: { $in: allProjectIds } })
      .select("id name projectId archived")
      .limit(500)
      .lean<Array<{ id?: string; name?: string; projectId?: string; archived?: boolean }>>(),
  ]);
  const campaignName = new Map(campaignDocs.map((c) => [String(c.id || ""), String(c.name || "")]));

  const reachNow: Reach = { sent: 0, replied: 0 };
  const reachPrev: Reach = { sent: 0, replied: 0 };
  const perCampaign: Array<{ id: string; name: string; projectId: string; now: Reach; prev: Reach }> = [];
  for (const s of snapshots) {
    const a = sumReach(s.dailyReach, range);
    const b = sumReach(s.dailyReach, prev);
    reachNow.sent += a.sent; reachNow.replied += a.replied;
    reachPrev.sent += b.sent; reachPrev.replied += b.replied;
    perCampaign.push({
      id: String(s.localId || ""),
      name: campaignName.get(String(s.localId || "")) || "Campaign",
      projectId: String(s.projectId || ""),
      now: a,
      prev: b,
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

  // --- KPI row ---------------------------------------------------------------------
  const showRate = pct(now.held, now.booked);
  const qualRate = pct(now.qualified, now.held);
  const qualRatePrev = pct(before.qualified, before.held);
  const hasMoney = now.pipelineAmount > 0 || before.pipelineAmount > 0;

  const kpis: Kpi[] = [
    {
      key: "sdrs",
      label: "Total SDRs",
      display: String(sdrCountNow),
      sub: `${new Set(sdrProjects.map((p) => (p.clientId || "").trim()).filter(Boolean)).size} territories`,
      delta: joinedInRange > 0 ? { value: joinedInRange, dir: "up", unit: "count" } : null,
      hint: "Active SDR workspaces in this company",
    },
    {
      key: "attainment",
      label: "Goal Attainment",
      display: `${attainNow}%`,
      sub: `${now.held} of ${Math.round(targetNow)} target`,
      delta: pointDelta(attainNow, attainPrev),
      hint: "Meetings held against the monthly target, scaled to the days in this range",
    },
    {
      key: "booked",
      label: "Meetings Booked",
      display: String(now.booked),
      sub: `${sdrCountNow > 0 ? (now.booked / sdrCountNow).toFixed(1) : "0"} per SDR`,
      delta: delta(now.booked, before.booked, "count"),
      hint: "Meetings dated inside this range, pipeline rows excluded",
    },
    {
      key: "held",
      label: "Meetings Held",
      display: String(now.held),
      sub: `${showRate}% show rate`,
      delta: delta(now.held, before.held, "count"),
      hint: "Meetings that actually happened",
    },
    {
      key: "qualified",
      label: "AE Qualified",
      display: `${qualRate}%`,
      sub: `${now.qualified} of ${now.held} held`,
      delta: pointDelta(qualRate, qualRatePrev),
      hint: "Held meetings an AE took on, or that moved to an opportunity or beyond",
    },
    hasMoney
      ? {
          key: "pipeline",
          label: "Pipeline Created",
          display: formatInrCompact(now.pipelineAmount),
          sub: "deal value added",
          delta: percentDelta(now.pipelineAmount, before.pipelineAmount),
          hint: "Sum of deal values on meetings in this range, lost ones excluded",
        }
      : {
          key: "pipeline",
          label: "Replies",
          display: String(reachNow.replied),
          sub: `${pct(reachNow.replied, reachNow.sent)}% reply rate`,
          delta: delta(reachNow.replied, reachPrev.replied, "count"),
          hint: "Replies across every campaign in this range — shown here until deal values are recorded",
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
  const projectById = new Map(projectDocs.map((p) => [String(p.id), p]));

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
      detail: behind
        .slice(0, 3)
        .map((s) => `${s.name} (${s.pace}%)`)
        .join(", ") + (behind.length > 3 ? `, +${behind.length - 3} more` : "") + ".",
      action: { label: "View Workload", href: "#team-projects" },
      severity: 80,
    });
  }

  const slipping = perCampaign
    .filter((c) => c.now.sent >= 200 && c.prev.sent >= 200)
    .map((c) => ({ ...c, rateNow: pct(c.now.replied, c.now.sent), ratePrev: pct(c.prev.replied, c.prev.sent) }))
    .filter((c) => c.ratePrev > 0 && (c.ratePrev - c.rateNow) / c.ratePrev >= 0.3)
    .sort((a, b) => (b.ratePrev - b.rateNow) - (a.ratePrev - a.rateNow))[0];
  if (slipping) {
    const drop = Math.round(((slipping.ratePrev - slipping.rateNow) / slipping.ratePrev) * 100);
    attention.push({
      id: `campaign-${slipping.id}`,
      tone: "rose",
      icon: "campaign",
      title: `Campaign: ${slipping.name} underperforming`,
      detail: `Reply rate down ${drop}% — ${slipping.rateNow}% on ${slipping.now.sent.toLocaleString()} sends this period.`,
      action: { label: "Investigate", href: slipping.projectId ? `/client/${slipping.projectId}?tab=campaigns` : "/campaigns" },
      severity: 85,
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

  const fellThrough = now.lost;
  if (fellThrough >= 3) {
    attention.push({
      id: "fell-through",
      tone: "rose",
      icon: "calendar",
      title: `${fellThrough} meetings didn't convert`,
      detail: `${now.noShow} no-show${now.noShow === 1 ? "" : "s"} and ${fellThrough - now.noShow} marked not interested in this range.`,
      action: { label: "View Feedback", href: "/master-meetings" },
      severity: 60 + fellThrough,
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
    attention: attention.slice(0, 5),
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
