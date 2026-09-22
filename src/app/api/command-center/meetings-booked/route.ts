import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import ProjectAccount from "@/lib/models/project-account";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { enterpriseActor } from "@/lib/enterprise";
import { countsAsAchieved, MEETING_STATUS_LABELS, OUTREACH_STATUS_LABELS } from "@/lib/client-data";
import { meetingDomainOf } from "@/lib/meeting-account-key";
import { dayKey, daysInRange, rangeLabel, shiftDay } from "@/lib/day-key";
import {
  comparisonLabel,
  DEFAULT_PRESET,
  formatInrCompact,
  LOST_STATUSES,
  pct,
  previousRange,
  proratedTarget,
  QUALIFIED_STATUSES,
  resolveRange,
  sanitizeRange,
  type DateRange,
  type Delta,
  type MeetingsBookedPayload,
  type RangePreset,
} from "@/lib/command-center";

/**
 * Meetings Booked, taken apart.
 *
 * The Command Center card answers "how many, and is that better than last week". This
 * answers the questions that follow: who booked them, off the back of which campaign,
 * through which channel, which accounts keep coming back, and what happened to the ones
 * that did not survive. Everything is the same meeting rows the headline is counted from,
 * grouped six ways — so a number here can always be traced back to the card that sent you.
 *
 * Mongo only, like the rest of this screen. No provider is called on the request path.
 */

export const dynamic = "force-dynamic";

type MeetingRow = {
  projectId: string;
  id: string;
  meetingDate?: string;
  meetingStatus?: string;
  outreachStatus?: string;
  contractAmount?: number;
  companyName?: string;
  contactEmail?: string;
  salesRep?: string;
  geo?: string;
  clientName?: string;
  assignedAe?: string;
  remarks?: string;
};

type Keyed = MeetingRow & { key: string; domain: string };

const inRange = (key: string, r: DateRange) => !!key && key >= r.from && key <= r.to;

function delta(now: number, before: number, unit: "count" | "percent" | "points"): Delta {
  const diff = Math.round(now - before);
  if (!Number.isFinite(diff) || diff === 0) return { value: 0, dir: "flat", unit };
  return { value: Math.abs(diff), dir: diff > 0 ? "up" : "down", unit };
}

/** Booked means a meeting was put in the diary; a pipeline row never was. */
const isBooked = (r: MeetingRow) => String(r.meetingStatus || "") !== "pipeline";
const isHeld = (r: MeetingRow) => countsAsAchieved(String(r.meetingStatus || ""), r.clientName, r.projectId);
const isQualified = (r: MeetingRow) =>
  QUALIFIED_STATUSES.has(String(r.meetingStatus || "")) || (isHeld(r) && !!String(r.assignedAe || "").trim());

function initialsOf(name: string): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}

export async function GET(req: NextRequest) {
  const actorEmail = (req.nextUrl.searchParams.get("actor") || "").trim().toLowerCase();
  if (!actorEmail) return NextResponse.json({ error: "actor required" }, { status: 400 });

  const ent = await enterpriseActor(actorEmail);
  if (!ent || ent.entRole !== "ent_admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const custom = sanitizeRange(sp.get("from") || "", sp.get("to") || "");
  const preset: RangePreset = custom ? "custom" : ((sp.get("preset") as RangePreset) || DEFAULT_PRESET);
  const range: DateRange = custom || resolveRange(preset);
  const prev = previousRange(range);
  const span = Math.max(1, daysInRange(range.from, range.to));

  await connectDB();

  const [projectDocs, memberDocs] = await Promise.all([
    Project.find({ companyId: ent.companyId })
      .select("id clientName clientId monthlyTargetInternal sdrEmail archived")
      .lean<Array<{ id: string; clientName?: string; clientId?: string; monthlyTargetInternal?: number; sdrEmail?: string; archived?: boolean }>>(),
    UserModel.find({ companyId: ent.companyId, accountType: "enterprise" })
      .select("email entRole").lean<Array<{ email: string; entRole?: string }>>(),
  ]);
  const headEmails = new Set(memberDocs.filter((m) => m.entRole === "ent_admin").map((m) => m.email.toLowerCase()));
  const allProjectIds = projectDocs.map((p) => String(p.id)).filter(Boolean);
  const sdrProjects = projectDocs.filter((p) => !headEmails.has(String(p.sdrEmail || "").toLowerCase()) && !p.archived);

  // Four periods of trend means reaching back four spans, not just one.
  const trendFrom = shiftDay(range.from, -span * 3);
  const rows: Keyed[] = (
    await ClientDetail.find({
      projectId: { $in: allProjectIds },
      $or: [
        { meetingDate: { $gte: trendFrom, $lte: range.to } },
        { meetingDate: { $not: /^\d{4}-\d{2}-\d{2}$/ } },
      ],
    })
      .select("projectId id meetingDate meetingStatus outreachStatus contractAmount companyName contactEmail salesRep geo clientName assignedAe remarks")
      .limit(20000)
      .lean<MeetingRow[]>()
  ).map((r) => ({ ...r, key: dayKey(r.meetingDate), domain: meetingDomainOf(String(r.contactEmail || "")) }));

  const inNow = rows.filter((r) => inRange(r.key, range) && isBooked(r));
  const inPrev = rows.filter((r) => inRange(r.key, prev) && isBooked(r));

  const booked = inNow.length;
  const bookedPrev = inPrev.length;
  const held = inNow.filter(isHeld).length;
  const heldPrev = inPrev.filter(isHeld).length;
  const qualified = inNow.filter(isQualified).length;
  const qualifiedPrev = inPrev.filter(isQualified).length;
  const pipelineAmount = inNow
    .filter((r) => !LOST_STATUSES.has(String(r.meetingStatus || "")))
    .reduce((s, r) => s + (Number(r.contractAmount) || 0), 0);
  const pipelinePrev = inPrev
    .filter((r) => !LOST_STATUSES.has(String(r.meetingStatus || "")))
    .reduce((s, r) => s + (Number(r.contractAmount) || 0), 0);
  const target = sdrProjects.reduce((s, p) => s + proratedTarget(Number(p.monthlyTargetInternal) || 0, range), 0);

  // --- Campaign reach, for the contacted→meeting conversion in the trend ------------
  const snapshots = await CampaignSnapshot.find({ projectId: { $in: allProjectIds } })
    .select("dailyReach").limit(500)
    .lean<Array<{ dailyReach?: unknown }>>();
  const repliedByDay = new Map<string, number>();
  for (const snap of snapshots) {
    if (!Array.isArray(snap.dailyReach)) continue;
    for (const raw of snap.dailyReach as Array<Record<string, unknown>>) {
      const k = dayKey(String(raw?.date || ""));
      if (k) repliedByDay.set(k, (repliedByDay.get(k) || 0) + (Number(raw?.replied) || 0));
    }
  }
  /**
   * Replies, not sends.
   *
   * A sequence sends the same person three or four times, so meetings-per-send lands at
   * a fraction of a percent — a number that looks broken and tells nobody anything. A
   * reply is one person answering once, and "of the people who answered, how many took a
   * meeting" is the rate a head of sales actually manages.
   */
  const repliedIn = (r: DateRange) => {
    let total = 0;
    for (const [k, v] of repliedByDay) if (inRange(k, r)) total += v;
    return total;
  };

  // --- Trend: four windows of the same length, oldest first -------------------------
  const trend = [3, 2, 1, 0].map((back) => {
    const window: DateRange = {
      from: shiftDay(range.from, -span * back),
      to: shiftDay(range.to, -span * back),
    };
    const count = rows.filter((r) => inRange(r.key, window) && isBooked(r)).length;
    const contacted = repliedIn(window);
    return {
      label: rangeLabel(window.from, window.to),
      booked: count,
      target: Math.round(sdrProjects.reduce((s, p) => s + proratedTarget(Number(p.monthlyTargetInternal) || 0, window), 0)),
      // A rate needs a denominator worth dividing by. Thirteen meetings against the
      // fifteen replies that happen to be on record reads as 87% and is an artefact of
      // how far back the campaign history goes, not a quarter anyone had.
      conversion: contacted >= 20 ? Number(((count / contacted) * 100).toFixed(1)) : null,
    };
  });

  // --- By SDR ------------------------------------------------------------------------
  const bySdr = sdrProjects
    .map((p) => {
      const mine = inNow.filter((r) => r.projectId === p.id);
      const minePrev = inPrev.filter((r) => r.projectId === p.id);
      const t = proratedTarget(Number(p.monthlyTargetInternal) || 0, range);
      return {
        id: String(p.id),
        name: String(p.clientName || p.id),
        initials: initialsOf(String(p.clientName || "")),
        region: String(p.clientId || ""),
        target: Math.round(t),
        booked: mine.length,
        toTarget: t > 0 ? Math.round((mine.length / t) * 100) : 0,
        vsPrev: minePrev.length > 0
          ? Math.round(((mine.length - minePrev.length) / minePrev.length) * 100)
          : (mine.length > 0 ? 100 : 0),
        href: `/client/${p.id}?tab=meetings`,
      };
    })
    .sort((a, b) => b.booked - a.booked);

  // --- By campaign -------------------------------------------------------------------
  //
  // A meeting carries no campaign of its own: it is filed against a person at a company.
  // The account is what knows which campaigns it was worked in, so the attribution goes
  // meeting → email domain → account → campaign. Meetings whose account was never in a
  // campaign are reported as such rather than spread across the ones that were.
  const domains = Array.from(new Set(inNow.map((r) => r.domain).filter(Boolean)));
  const accounts = domains.length > 0
    ? await ProjectAccount.find({ projectId: { $in: allProjectIds }, acctKey: { $in: domains } })
        .select("acctKey company campaignNames verified signalScore")
        .limit(5000)
        .lean<Array<{ acctKey?: string; company?: string; campaignNames?: Record<string, string>; verified?: boolean; signalScore?: number }>>()
    : [];
  const accountByDomain = new Map(accounts.map((a) => [String(a.acctKey || ""), a]));

  const campaignTally = new Map<string, number>();
  for (const r of inNow) {
    const names = Object.values(accountByDomain.get(r.domain)?.campaignNames || {}).filter(Boolean) as string[];
    if (names.length === 0) {
      campaignTally.set("Not attributed to a campaign", (campaignTally.get("Not attributed to a campaign") || 0) + 1);
      continue;
    }
    // One meeting, one campaign: the first the account was worked in, so the shares add
    // up to the number of meetings rather than to something larger than it.
    const name = names[0];
    campaignTally.set(name, (campaignTally.get(name) || 0) + 1);
  }
  const byCampaign = Array.from(campaignTally.entries())
    .map(([name, count]) => ({ name, booked: count, share: pct(count, booked) }))
    .sort((a, b) => b.booked - a.booked)
    .slice(0, 6);

  // --- By source ----------------------------------------------------------------------
  const sourceTally = new Map<string, number>();
  for (const r of inNow) {
    const key = String(r.outreachStatus || "") || "email";
    sourceTally.set(key, (sourceTally.get(key) || 0) + 1);
  }
  const bySource = Array.from(sourceTally.entries())
    .map(([key, count]) => ({
      key,
      label: OUTREACH_STATUS_LABELS[key as keyof typeof OUTREACH_STATUS_LABELS] || key,
      count,
      share: pct(count, booked),
    }))
    .sort((a, b) => b.count - a.count);

  // --- Top accounts --------------------------------------------------------------------
  const accountTally = new Map<string, { company: string; domain: string; booked: number; best: string }>();
  const RANK = ["dealWon", "contractSent", "opportunity", "done", "scheduled", "pipeline", "noShow", "notInterested", "dealLost"];
  for (const r of inNow) {
    const keyName = String(r.companyName || r.domain || "").trim() || "—";
    const cur = accountTally.get(keyName) || { company: keyName, domain: r.domain, booked: 0, best: "" };
    cur.booked += 1;
    const status = String(r.meetingStatus || "");
    const curRank = RANK.indexOf(cur.best);
    const newRank = RANK.indexOf(status);
    if (cur.best === "" || (newRank !== -1 && (curRank === -1 || newRank < curRank))) cur.best = status;
    accountTally.set(keyName, cur);
  }
  const topAccounts = Array.from(accountTally.values())
    .sort((a, b) => b.booked - a.booked)
    .slice(0, 6)
    .map((a) => {
      const acct = accountByDomain.get(a.domain);
      const campaign = Object.values(acct?.campaignNames || {}).filter(Boolean)[0] as string | undefined;
      return {
        company: a.company,
        campaign: campaign || "—",
        booked: a.booked,
        status: MEETING_STATUS_LABELS[a.best as keyof typeof MEETING_STATUS_LABELS] || "Booked",
        statusKey: a.best,
      };
    });

  // --- Quality after the booking ---------------------------------------------------------
  const withValue = inNow.filter((r) => (Number(r.contractAmount) || 0) > 0 && !LOST_STATUSES.has(String(r.meetingStatus || ""))).length;
  const quality = [
    { key: "booked", label: "Booked", value: booked, share: 100 },
    { key: "held", label: "Held", value: held, share: pct(held, booked) },
    { key: "qualified", label: "Qualified by AE", value: qualified, share: pct(qualified, booked) },
    { key: "pipeline", label: "Pipeline Created", value: withValue, share: pct(withValue, booked) },
  ];

  // --- Why the rest fell over --------------------------------------------------------------
  const lost = inNow.filter((r) => LOST_STATUSES.has(String(r.meetingStatus || "")));
  const reasonTally = new Map<string, number>();
  for (const r of lost) {
    const raw = String(r.remarks || "").trim();
    const label = raw || (String(r.meetingStatus || "") === "noShow" ? "No-show, no reason recorded" : "No reason recorded");
    reasonTally.set(label, (reasonTally.get(label) || 0) + 1);
  }
  const reasons = Array.from(reasonTally.entries())
    .map(([label, count]) => ({ label, count, share: pct(count, lost.length) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  // --- What the numbers add up to -----------------------------------------------------------
  const insights: MeetingsBookedPayload["insights"] = [];
  const bookedChange = bookedPrev > 0 ? Math.round(((booked - bookedPrev) / bookedPrev) * 100) : (booked > 0 ? 100 : 0);
  insights.push({
    tone: bookedChange >= 0 ? "up" : "down",
    title: `Meetings booked are ${bookedChange >= 0 ? "up" : "down"} ${Math.abs(bookedChange)}% this period`,
    detail: `Your team booked ${booked} meeting${booked === 1 ? "" : "s"}, against ${bookedPrev} in the period before. ${held} of them have been held so far (${pct(held, booked)}% show rate).`,
  });

  // Regions move before people do — a whole patch slipping is a different problem from
  // one rep having a bad week, and the two need different answers.
  const geoNow = new Map<string, number>();
  const geoPrev = new Map<string, number>();
  for (const r of inNow) { const g = String(r.geo || "").trim(); if (g) geoNow.set(g, (geoNow.get(g) || 0) + 1); }
  for (const r of inPrev) { const g = String(r.geo || "").trim(); if (g) geoPrev.set(g, (geoPrev.get(g) || 0) + 1); }
  const geoMoves = Array.from(new Set([...geoNow.keys(), ...geoPrev.keys()]))
    .map((g) => {
      const a = geoNow.get(g) || 0;
      const b = geoPrev.get(g) || 0;
      return { geo: g, now: a, prev: b, change: b > 0 ? Math.round(((a - b) / b) * 100) : (a > 0 ? 100 : 0) };
    })
    .filter((m) => m.now + m.prev >= 2)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  if (geoMoves[0]) {
    const m = geoMoves[0];
    insights.push({
      tone: m.change >= 0 ? "up" : "down",
      title: `${m.geo} bookings ${m.change >= 0 ? "increased" : "fell"} by ${Math.abs(m.change)}%`,
      detail: `${m.now} booked there this period against ${m.prev} before.`,
    });
  }
  const topSdr = bySdr[0];
  if (topSdr && topSdr.booked > 0) {
    insights.push({
      tone: "idea",
      title: `${topSdr.name} is carrying the period`,
      detail: `${topSdr.booked} of ${booked} meetings (${pct(topSdr.booked, booked)}%), at ${topSdr.toTarget}% of their target for these days.`,
    });
  }
  const topCampaign = byCampaign.find((c) => c.name !== "Not attributed to a campaign");
  if (topCampaign) {
    insights.push({
      tone: "idea",
      title: `Campaign: ${topCampaign.name} is doing the work`,
      detail: `${topCampaign.booked} of the meetings booked this period (${topCampaign.share}%) came off accounts it touched.`,
    });
  }

  const payload: MeetingsBookedPayload = {
    ok: true,
    company: ent.company?.name || "Workspace",
    range: {
      ...range,
      label: rangeLabel(range.from, range.to),
      preset,
      comparison: comparisonLabel(range),
      prev,
    },
    kpis: [
      { key: "booked", label: "Meetings Booked", display: String(booked), sub: `${pct(booked, Math.round(target) || booked)}% of target`, delta: delta(booked, bookedPrev, "count"), hint: "Meetings dated in this range, pipeline rows excluded", href: "/master-meetings", spark: [] },
      { key: "target", label: "Target Meetings", display: String(Math.round(target)), sub: `${pct(booked, Math.round(target) || 1)}% to target`, delta: null, hint: "Monthly targets scaled to the days in this range", href: "/members", spark: [] },
      { key: "held", label: "Meetings Held", display: String(held), sub: `${pct(held, booked)}% show rate`, delta: delta(held, heldPrev, "count"), hint: "Meetings that actually happened", href: "/master-meetings", spark: [] },
      { key: "qualified", label: "AE Qualified", display: `${pct(qualified, held)}%`, sub: `${qualified} of ${held} held`, delta: delta(pct(qualified, held), pct(qualifiedPrev, heldPrev), "points"), hint: "Held meetings an AE took on, or that moved to an opportunity or beyond", href: "/master-meetings", spark: [] },
      { key: "pipeline", label: "Pipeline Created", display: formatInrCompact(pipelineAmount), sub: "deal value added", delta: pipelinePrev > 0 ? delta(Math.round(((pipelineAmount - pipelinePrev) / pipelinePrev) * 100), 0, "percent") : null, hint: "Sum of deal values on these meetings, lost ones excluded", href: "/reports", spark: [] },
    ],
    trend,
    insights: insights.slice(0, 4),
    bySdr: bySdr.slice(0, 8),
    byCampaign,
    bySource,
    topAccounts,
    quality,
    reasons,
    lostTotal: lost.length,
    generatedAt: new Date().toISOString(),
  };

  return NextResponse.json(payload);
}
