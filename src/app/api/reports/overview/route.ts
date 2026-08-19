import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import ClientCampaign from "@/lib/models/client-campaign";
import ClientDetail from "@/lib/models/client-detail";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import {
  fetchCampaignAnalytics,
  fetchCampaignAnalyticsByDate,
  fetchCampaignAnalyticsRange,
  fetchCampaignSequences,
  fetchCampaignStatistics,
  getCampaignReplyMetrics,
} from "@/lib/smartlead";
import { swr } from "@/lib/server-cache";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/portal-access";
import { isDemoProject, demoReport } from "@/lib/demo-data";
import { scopeFor, tenancyOf } from "@/lib/tenancy";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const REPORTS_FRESH_MS = 90_000;
const REPORTS_SNAPSHOT_TTL_MS = 30 * 60_000;

type RangePreset = "7d" | "14d" | "30d" | "90d";

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

function parseRange(raw: string | null): RangePreset {
  if (raw === "7d" || raw === "14d" || raw === "30d" || raw === "90d") return raw;
  return "30d";
}

function daysFor(r: RangePreset): number {
  return { "7d": 7, "14d": 14, "30d": 30, "90d": 90 }[r];
}

function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function shortDay(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function pct(n: number, d: number, digits = 1): number {
  if (!d) return 0;
  return Math.round((n / d) * Math.pow(10, digits + 2)) / Math.pow(10, digits);
}

function num(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") { const p = Number(v); return Number.isFinite(p) ? p : 0; }
  return 0;
}

const INDUSTRY_PATTERNS = [/industry/i, /sector/i, /vertical/i, /^category$/i];
const LOCATION_PATTERNS = [/location/i, /^city$/i, /country/i, /^geo$/i, /geography/i, /region/i];
function pickExtra(extras: Record<string, unknown> | null | undefined, patterns: RegExp[]): string {
  if (!extras) return "";
  for (const k of Object.keys(extras)) {
    for (const p of patterns) {
      if (p.test(k)) {
        const v = String(extras[k] ?? "").trim();
        if (v) return v;
      }
    }
  }
  return "";
}
function normalizeSubject(raw: string): string {
  let t = (raw || "").trim();
  t = t.replace(/[,\-–—]\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s*$/, "");
  t = t.replace(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s*,\s*/, "");
  return t.replace(/\s+/g, " ").trim();
}
function bandFor(score: number | null): "high" | "good" | "needs" | "low" | "none" {
  if (score == null || !Number.isFinite(score)) return "none";
  if (score >= 80) return "high";
  if (score >= 60) return "good";
  if (score >= 40) return "needs";
  return "low";
}
const PERSONA_PATTERNS: Array<{ key: string; label: string; regex: RegExp }> = [
  { key: "founder_ceo", label: "Founder / CEO", regex: /\b(founder|co-?founder|ceo|chief executive)\b/i },
  { key: "cxo", label: "C-Level (other)", regex: /\b(cmo|cto|cfo|coo|cro|cpo|chief)\b/i },
  { key: "vp", label: "VP", regex: /\bvp\b|vice president/i },
  { key: "head", label: "Head of", regex: /\bhead\s+of\b/i },
  { key: "director", label: "Director", regex: /\bdirector\b/i },
  { key: "manager", label: "Manager", regex: /\bmanager\b/i },
  { key: "lead", label: "Lead / Principal", regex: /\b(lead|principal)\b/i },
  { key: "individual", label: "Individual Contributor", regex: /\b(engineer|developer|designer|analyst|specialist|consultant|associate)\b/i },
];

function parseDateLoose(s: unknown): number | null {
  if (!s || typeof s !== "string") return null;
  const t = s.trim();
  if (!t) return null;
  let d = new Date(t);
  if (!Number.isFinite(d.getTime())) {
    const m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (m) {
      const mm = Number(m[1]);
      const dd = Number(m[2]);
      let yy = Number(m[3]);
      if (yy < 100) yy += 2000;
      d = new Date(yy, mm - 1, dd);
    }
  }
  if (!Number.isFinite(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

type TotalsAcc = { sent: number; opens: number; uniqueOpens: number; replies: number; uniqueReplies: number; positive: number; bounces: number; unsubs: number; totalLeadsOnCampaigns: number };
function emptyTotals(): TotalsAcc {
  return { sent: 0, opens: 0, uniqueOpens: 0, replies: 0, uniqueReplies: 0, positive: 0, bounces: 0, unsubs: 0, totalLeadsOnCampaigns: 0 };
}

type LocalCampaignLite = {
  id: string;
  name: string;
  smartleadCampaignId?: number | null;
  status?: string;
  angles?: string[];
  sequenceSteps?: Array<{ step?: number; subject?: string; body?: string }>;
};

type ProjectScope = {
  id: string;
  clientName: string;
  smartleadCampaignIds: string[];
  localCampaigns: LocalCampaignLite[];
};

async function loadScope(projectId: string | null, clientNameFilter: string | null, actor: string): Promise<ProjectScope[]> {
  await connectDB();
  if (projectId) {
    const p = await Project.findOne({ id: projectId }).lean<{ id: string; clientName?: string; smartleadCampaignIds?: string[] }>();
    if (!p) return [];
    const local = await ClientCampaign.find({ projectId, archived: { $ne: true } }).lean<LocalCampaignLite[]>();
    const localIds = local.map((c) => c.smartleadCampaignId ? String(c.smartleadCampaignId) : "").filter(Boolean);
    const ids = Array.from(new Set([...(p.smartleadCampaignIds || []).map(String), ...localIds]));
    return [{ id: p.id, clientName: p.clientName || "", smartleadCampaignIds: ids, localCampaigns: local }];
  }
  const projects = await Project.find(await scopeFor(actor)).lean<Array<{ id: string; clientName?: string; smartleadCampaignIds?: string[] }>>();
  const filtered = clientNameFilter
    ? projects.filter((p) => (p.clientName || "").toLowerCase().includes(clientNameFilter.toLowerCase()))
    : projects;
  const scope: ProjectScope[] = [];
  for (const p of filtered) {
    const local = await ClientCampaign.find({ projectId: p.id, archived: { $ne: true } }).lean<LocalCampaignLite[]>();
    const localIds = local.map((c) => c.smartleadCampaignId ? String(c.smartleadCampaignId) : "").filter(Boolean);
    const ids = Array.from(new Set([...(p.smartleadCampaignIds || []).map(String), ...localIds]));
    scope.push({ id: p.id, clientName: p.clientName || "", smartleadCampaignIds: ids, localCampaigns: local });
  }
  return scope;
}

export async function GET(req: NextRequest) {
  const projectId = req.nextUrl.searchParams.get("projectId");
  const clientNameFilter = req.nextUrl.searchParams.get("clientName")?.trim() || "";
  const range = parseRange(req.nextUrl.searchParams.get("range"));

  if (isDemoProject(projectId)) return NextResponse.json(demoReport(range));

  // A client may only pull their OWN project's report (never the master report
  // or another client's). Admin/pod callers are unaffected.
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (actor && actor !== SUPERADMIN_EMAIL) {
    await connectDB();
    const u = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string }>();
    if ((u?.role || "") === "client") {
      if (!projectId || !(await clientOwnsProject(actor, projectId))) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }
  }
  // The tenant is part of the key: the master report aggregates across projects, so a
  // shared key would hand one tenancy's totals to the other.
  const t = await tenancyOf(actor);
  const tenantKey = t.kind === "enterprise" ? t.companyId : "agency";
  const cacheKey = `reports-overview:${tenantKey}:${projectId || "all"}:${clientNameFilter}:${range}`;
  const { value: payload, stale, computedAt } = await swr(cacheKey, { freshMs: REPORTS_FRESH_MS, snapshotTtlMs: REPORTS_SNAPSHOT_TTL_MS }, async () => {
  const days = daysFor(range);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const from = new Date(today);
  from.setDate(from.getDate() - (days - 1));
  const labels: string[] = [];
  const isoDates: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    labels.push(shortDay(d));
    isoDates.push(isoDay(d));
  }

  const scope = await loadScope(projectId, clientNameFilter || null, actor);
  const projectName = projectId && scope[0] ? scope[0].clientName : "All clients";
  const allSmartleadIdsRaw = Array.from(new Set(scope.flatMap((s) => s.smartleadCampaignIds)));
  const MASTER_CAMPAIGN_CAP = 30;
  const allSmartleadIds = projectId ? allSmartleadIdsRaw : allSmartleadIdsRaw.slice(0, MASTER_CAMPAIGN_CAP);
  const truncated = allSmartleadIdsRaw.length > allSmartleadIds.length;

  const apiKeyConfigured = !!process.env.SMARTLEAD_API_KEY;
  const rangeFromIso = isoDates[0];
  const rangeToIso = isoDates[isoDates.length - 1];
  const totals = emptyTotals();
  // Lifetime pipeline figures for the "At a Glance" panel (never range-scoped).
  const life = { sent: 0, leads: 0 };
  const perCampaignTotals = new Map<string, TotalsAcc & { name: string; projectId: string; localId: string | null; angles: string[]; status: string }>();
  const localCampByPair = new Map<string, { id: string; name: string; angles: string[]; projectId: string }>();
  for (const s of scope) {
    for (const lc of s.localCampaigns) {
      if (lc.smartleadCampaignId) {
        localCampByPair.set(String(lc.smartleadCampaignId), { id: lc.id, name: lc.name, angles: lc.angles || [], projectId: s.id });
      }
    }
  }

  if (apiKeyConfigured && allSmartleadIds.length > 0) {
    await Promise.all(allSmartleadIds.map(async (id) => {
      // Range-scoped numbers (sent/opens/replies/bounces/unsubs) come from the
      // analytics-by-date window; lifetime analytics is used only for status,
      // name, and pipeline (total leads / lifetime sent).
      const [ranged, a, reply] = await Promise.all([
        withTimeout(fetchCampaignAnalyticsRange(id, rangeFromIso, rangeToIso), 12_000, null).catch(() => null),
        withTimeout(fetchCampaignAnalytics(id), 6_000, null).catch(() => null),
        withTimeout(
          getCampaignReplyMetrics(id).catch(() => ({ uniqueReplyCount: 0, positiveReplyCount: 0 })),
          4_000,
          { uniqueReplyCount: 0, positiveReplyCount: 0 },
        ),
      ]);
      if (!ranged && !a) return;
      const sent = num(ranged?.sent_count);
      const opens = num(ranged?.open_count);
      const uniqueOpens = num(ranged?.unique_open_count) || opens;
      const replies = num(ranged?.reply_count);
      const uniqueReplies = num(ranged?.unique_reply_count) || replies;
      // Positive replies aren't available per-date, so scale the lifetime
      // positive count into this window by the range's share of replies.
      const lifeReplies = num(a?.reply_count);
      const positive = lifeReplies > 0
        ? Math.min(uniqueReplies, Math.round(reply.positiveReplyCount * (uniqueReplies / lifeReplies)))
        : Math.min(uniqueReplies, reply.positiveReplyCount);
      const bounces = num(ranged?.bounce_count);
      const unsubs = num(ranged?.unsubscribed_count);
      const totalLeads = num(a?.total_count);
      totals.sent += sent;
      totals.opens += opens;
      totals.uniqueOpens += uniqueOpens;
      totals.replies += replies;
      totals.uniqueReplies += uniqueReplies;
      totals.positive += positive;
      totals.bounces += bounces;
      totals.unsubs += unsubs;
      totals.totalLeadsOnCampaigns += totalLeads;
      life.sent += num(a?.sent_count);
      life.leads += totalLeads;
      const local = localCampByPair.get(id);
      perCampaignTotals.set(id, {
        ...emptyTotals(),
        sent, opens, uniqueOpens, replies, uniqueReplies, positive, bounces, unsubs, totalLeadsOnCampaigns: totalLeads,
        name: local?.name || a?.campaign_name || `Campaign #${id}`,
        projectId: local?.projectId || (projectId || ""),
        localId: local?.id || null,
        angles: local?.angles || [],
        status: String(a?.campaign_status || "").toLowerCase(),
      });
    }));
  }

  const trend = {
    labels,
    isoDates,
    sent: new Array(days).fill(0) as number[],
    opens: new Array(days).fill(0) as number[],
    replies: new Array(days).fill(0) as number[],
    meetings: new Array(days).fill(0) as number[],
  };
  if (apiKeyConfigured && allSmartleadIds.length > 0) {
    const trendCampaignCap = projectId ? 8 : 5;
    const trendDayCap = projectId ? days : Math.min(days, 14);
    const idsForTrend = allSmartleadIds.slice(0, trendCampaignCap);
    const datesForTrend = isoDates.slice(-trendDayCap);
    const trendOffset = isoDates.length - datesForTrend.length;
    await withTimeout(
      Promise.all(idsForTrend.flatMap((id) =>
        datesForTrend.map((iso, j) => {
          const i = j + trendOffset;
          return withTimeout(fetchCampaignAnalyticsByDate(id, iso, iso), 4_000, null).then((d) => {
            if (!d) return;
            trend.sent[i] += num(d.sent_count);
            trend.opens[i] += num(d.unique_open_count ?? d.open_count);
            trend.replies[i] += num(d.unique_reply_count ?? d.reply_count);
          }).catch(() => undefined);
        }),
      )),
      15_000,
      [],
    );
  }

  const detailFilter: Record<string, unknown> = projectId ? { projectId } : {};
  const meetings = await ClientDetail.find(detailFilter).limit(2000).lean<Array<{ projectId: string; meetingStatus?: string; meetingDate?: string; companyName?: string }>>();
  let meetingsBookedInRange = 0;
  let pipelineCount = 0;
  const meetingStatusCounts: Record<string, number> = {};
  for (const m of meetings) {
    const status = String(m.meetingStatus || "scheduled");
    meetingStatusCounts[status] = (meetingStatusCounts[status] || 0) + 1;
    const t = parseDateLoose(m.meetingDate);
    if (t == null) continue;
    if (t >= from.getTime() && t <= today.getTime()) {
      if (status === "scheduled" || status === "done" || status === "signupInitiated" || status === "signupCompleted" || status === "firstTransactionDone") {
        meetingsBookedInRange++;
        const idx = Math.floor((t - from.getTime()) / 86_400_000);
        if (idx >= 0 && idx < days) trend.meetings[idx]++;
      }
      if (status === "pipeline") pipelineCount++;
    }
  }

  const totalAccounts = await ProjectAccount.countDocuments(
    projectId ? { projectId, dnc: { $ne: true }, junk: { $ne: true } } : { dnc: { $ne: true }, junk: { $ne: true } },
  ).catch(() => 0);

  const totalLeads = await AccountLeadLink.countDocuments(
    projectId ? { projectId, dnc: { $ne: true } } : { dnc: { $ne: true } },
  ).catch(() => 0);

  const allCampaigns = await ClientCampaign.find(detailFilter).lean<Array<{ status?: string; archived?: boolean }>>();
  const liveActiveCampaigns = Array.from(perCampaignTotals.values()).filter((c) => c.status === "active").length;
  const activeCampaigns = perCampaignTotals.size > 0
    ? liveActiveCampaigns
    : allCampaigns.filter((c) => !c.archived && (c.status === "active" || c.status === "planning")).length;

  const kpis = {
    emailsSent: totals.sent,
    openRate: pct(totals.uniqueOpens, totals.sent),
    replyRate: pct(totals.uniqueReplies, totals.sent),
    positiveReplyRate: pct(totals.positive, totals.sent),
    meetingsBooked: meetingsBookedInRange,
    pipelineGenerated: pipelineCount,
    deltas: {},
  };

  const repliesByOutcome = [
    { label: "Positive", value: totals.positive, color: "#10b981" },
    { label: "Other Replies", value: Math.max(0, totals.uniqueReplies - totals.positive), color: "#94a3b8" },
    { label: "Bounced", value: totals.bounces, color: "#f43f5e" },
    { label: "Unsubscribed", value: totals.unsubs, color: "#f59e0b" },
  ];

  const meetingsByOutcome = [
    { label: "Completed", value: meetingStatusCounts.done || 0, color: "#10b981" },
    { label: "Scheduled", value: meetingStatusCounts.scheduled || 0, color: "#0ea5e9" },
    { label: "Pipeline", value: meetingStatusCounts.pipeline || 0, color: "#E56B2C" },
    { label: "Signup Initiated", value: meetingStatusCounts.signupInitiated || 0, color: "#C94C1E" },
    { label: "Signup Completed", value: meetingStatusCounts.signupCompleted || 0, color: "#22c55e" },
    { label: "No Show", value: meetingStatusCounts.noShow || 0, color: "#94a3b8" },
    { label: "Not Interested", value: meetingStatusCounts.notInterested || 0, color: "#ef4444" },
  ].filter((x) => x.value > 0);

  const atAGlance = {
    activeCampaigns,
    totalAccounts,
    totalLeads,
    emailsInPipeline: Math.max(0, life.leads - life.sent),
    bounced: totals.bounces,
    unsubscribed: totals.unsubs,
  };

  const topCampaigns = Array.from(perCampaignTotals.values())
    .map((c) => ({
      id: c.localId,
      name: c.name,
      projectId: c.projectId,
      sent: c.sent,
      replies: c.uniqueReplies,
      replyRate: pct(c.uniqueReplies, c.sent),
      positive: c.positive,
      positiveRate: pct(c.positive, c.sent),
      angles: c.angles,
    }))
    .sort((a, b) => b.replyRate - a.replyRate || b.sent - a.sent)
    .slice(0, 8);

  const angleBuckets = new Map<string, { angle: string; sent: number; replies: number; positive: number }>();
  for (const c of perCampaignTotals.values()) {
    if (!c.angles || c.angles.length === 0) continue;
    const share = 1 / c.angles.length;
    for (const a of c.angles) {
      const key = a.trim();
      if (!key) continue;
      const acc = angleBuckets.get(key) || { angle: key, sent: 0, replies: 0, positive: 0 };
      acc.sent += Math.round(c.sent * share);
      acc.replies += Math.round(c.uniqueReplies * share);
      acc.positive += Math.round(c.positive * share);
      angleBuckets.set(key, acc);
    }
  }
  const topAngles = Array.from(angleBuckets.values())
    .map((a) => ({ ...a, replyRate: pct(a.replies, a.sent), positiveRate: pct(a.positive, a.sent) }))
    .sort((a, b) => b.replyRate - a.replyRate || b.sent - a.sent)
    .slice(0, 6);

  const campaignsFull = Array.from(perCampaignTotals.values()).map((c) => {
    const local = scope.flatMap((s) => s.localCampaigns).find((lc) => lc.id === c.localId);
    return {
      id: c.localId,
      smartleadId: Array.from(perCampaignTotals.entries()).find(([, v]) => v === c)?.[0] || "",
      name: c.name,
      projectId: c.projectId,
      status: c.status || (local?.status || "").toLowerCase() || "active",
      sent: c.sent,
      opens: c.uniqueOpens,
      replies: c.uniqueReplies,
      positive: c.positive,
      bounces: c.bounces,
      unsubs: c.unsubs,
      openRate: pct(c.uniqueOpens, c.sent),
      replyRate: pct(c.uniqueReplies, c.sent),
      positiveRate: pct(c.positive, c.sent),
      angles: c.angles,
    };
  }).sort((a, b) => b.sent - a.sent);

  const projectAccounts = await ProjectAccount.find(projectId ? { projectId } : {})
    .select("projectId domain company extras score signalScore verified dnc junk")
    .lean<Array<{ projectId: string; domain: string; company?: string; extras?: Record<string, unknown>; score?: number | null; signalScore?: number | null; verified?: boolean; dnc?: boolean; junk?: boolean }>>();
  const industryCounts = new Map<string, number>();
  const locationCounts = new Map<string, number>();
  const scoreBandCounts = { high: 0, good: 0, needs: 0, low: 0, none: 0 };
  const domainToIndustry = new Map<string, string>();
  const companyToIndustry = new Map<string, string>();
  const domainToCompany = new Map<string, string>();
  const topAccountsAll: Array<{ domain: string; company: string; industry: string; location: string; finalScore: number | null; verified: boolean; projectId: string }> = [];
  for (const a of projectAccounts) {
    if (a.dnc || a.junk) continue;
    const extras = (a.extras || {}) as Record<string, unknown>;
    const industry = pickExtra(extras, INDUSTRY_PATTERNS);
    const location = pickExtra(extras, LOCATION_PATTERNS);
    if (industry) industryCounts.set(industry, (industryCounts.get(industry) || 0) + 1);
    if (location) locationCounts.set(location, (locationCounts.get(location) || 0) + 1);
    const score = typeof a.score === "number" ? a.score : (typeof a.signalScore === "number" ? a.signalScore : null);
    scoreBandCounts[bandFor(score)]++;
    const dn = (a.domain || "").toLowerCase().trim();
    const co = a.company || a.domain || "";
    if (dn && industry && !domainToIndustry.has(dn)) domainToIndustry.set(dn, industry);
    if (co && industry && !companyToIndustry.has(co.toLowerCase())) companyToIndustry.set(co.toLowerCase(), industry);
    if (dn) domainToCompany.set(dn, co);
    topAccountsAll.push({ domain: a.domain, company: co, industry, location, finalScore: score, verified: !!a.verified, projectId: a.projectId });
  }
  topAccountsAll.sort((a, b) => (b.finalScore ?? -1) - (a.finalScore ?? -1));
  const accountsBreakdown = {
    total: topAccountsAll.length,
    verified: topAccountsAll.filter((a) => a.verified).length,
    byBand: scoreBandCounts,
    byIndustry: Array.from(industryCounts.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 10),
    byLocation: Array.from(locationCounts.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 10),
    top: topAccountsAll.slice(0, 12),
  };

  const leadLinks = await AccountLeadLink.find(projectId ? { projectId } : {})
    .select("projectId accountDomain title campaignIds verified dnc stage")
    .limit(60000)
    .lean<Array<{ projectId: string; accountDomain?: string; title?: string; campaignIds?: string[]; verified?: boolean; dnc?: boolean; stage?: string }>>();
  const jobTitleCounts = new Map<string, number>();
  const companyCounts = new Map<string, number>();
  let leadsCount = 0;
  for (const l of leadLinks) {
    if (l.dnc) continue;
    leadsCount++;
    const title = (l.title || "").trim();
    if (title) jobTitleCounts.set(title, (jobTitleCounts.get(title) || 0) + 1);
    const dn = (l.accountDomain || "").toLowerCase().trim();
    const company = domainToCompany.get(dn) || dn;
    if (company) companyCounts.set(company, (companyCounts.get(company) || 0) + 1);
  }
  const leadsFunnel = {
    totalLeads: leadsCount,
    sent: totals.sent,
    opened: totals.uniqueOpens,
    replied: totals.uniqueReplies,
    positive: totals.positive,
    meetings: meetingsBookedInRange,
  };

  const personaBuckets = new Map<string, { key: string; label: string; count: number; titles: Set<string> }>();
  for (const [title, count] of jobTitleCounts.entries()) {
    const matched = PERSONA_PATTERNS.find((p) => p.regex.test(title));
    const bucketKey = matched?.key || "other";
    const bucketLabel = matched?.label || "Other";
    const acc = personaBuckets.get(bucketKey) || { key: bucketKey, label: bucketLabel, count: 0, titles: new Set<string>() };
    acc.count += count;
    if (acc.titles.size < 5) acc.titles.add(title);
    personaBuckets.set(bucketKey, acc);
  }
  const personas = Array.from(personaBuckets.values())
    .map((p) => ({ key: p.key, label: p.label, count: p.count, sampleTitles: Array.from(p.titles) }))
    .sort((a, b) => b.count - a.count);

  const meetingsList = meetings
    .map((m) => {
      const t = parseDateLoose(m.meetingDate);
      return { ...m, ts: t };
    })
    .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0))
    .slice(0, 30)
    .map((m) => ({
      projectId: m.projectId,
      company: m.companyName || "",
      status: m.meetingStatus || "scheduled",
      date: m.meetingDate || "",
    }));

  const meetingsConversion = {
    booked: (meetingStatusCounts.scheduled || 0) + (meetingStatusCounts.done || 0),
    completed: meetingStatusCounts.done || 0,
    signupInitiated: meetingStatusCounts.signupInitiated || 0,
    signupCompleted: meetingStatusCounts.signupCompleted || 0,
    firstTransaction: meetingStatusCounts.firstTransactionDone || 0,
  };

  type SequenceStepStat = { step: number; campaigns: number; sentEstimate: number; subjects: Array<{ subject: string; campaign: string }> };
  const sequenceStats = new Map<number, SequenceStepStat>();
  if (apiKeyConfigured && allSmartleadIds.length > 0) {
    const slIdsForStories = allSmartleadIds.slice(0, projectId ? 10 : 4);
    const sequencesPerCampaign = await withTimeout(
      Promise.all(slIdsForStories.map(async (id) => {
        const seqs = await withTimeout(fetchCampaignSequences(id), 4_000, []).catch(() => []);
        const camp = perCampaignTotals.get(id);
        return { id, name: camp?.name || `Campaign #${id}`, sent: camp?.sent || 0, sequences: seqs };
      })),
      8_000,
      [] as Array<{ id: string; name: string; sent: number; sequences: Awaited<ReturnType<typeof fetchCampaignSequences>> }>,
    );
    for (const c of sequencesPerCampaign) {
      for (const s of c.sequences) {
        const stepNum = Number(s.seq_number ?? 0);
        if (!stepNum) continue;
        const variant = s.sequence_variants?.[0];
        const subj = (variant?.subject || s.subject || "").trim();
        const acc = sequenceStats.get(stepNum) || { step: stepNum, campaigns: 0, sentEstimate: 0, subjects: [] };
        acc.campaigns++;
        acc.sentEstimate += Math.round(c.sent / Math.max(1, c.sequences.length));
        const norm = subj.toLowerCase();
        const dup = acc.subjects.some((x) => x.subject.toLowerCase() === norm);
        if (subj && !dup && acc.subjects.length < 6) acc.subjects.push({ subject: subj, campaign: c.name });
        sequenceStats.set(stepNum, acc);
      }
    }
  }
  const stories = Array.from(sequenceStats.values()).sort((a, b) => a.step - b.step);

  type MemberAgg = { rep: string; meetings: number; completed: number; scheduled: number; pipeline: number; signupCompleted: number; firstTransaction: number; noShow: number; notInterested: number };
  const memberMap = new Map<string, MemberAgg>();
  for (const m of meetings) {
    const rep = String((m as { salesRep?: string }).salesRep || "").trim();
    if (!rep) continue;
    const acc = memberMap.get(rep) || { rep, meetings: 0, completed: 0, scheduled: 0, pipeline: 0, signupCompleted: 0, firstTransaction: 0, noShow: 0, notInterested: 0 };
    acc.meetings++;
    const st = String(m.meetingStatus || "");
    if (st === "done") acc.completed++;
    else if (st === "scheduled") acc.scheduled++;
    else if (st === "pipeline") acc.pipeline++;
    else if (st === "signupCompleted") acc.signupCompleted++;
    else if (st === "firstTransactionDone") acc.firstTransaction++;
    else if (st === "noShow") acc.noShow++;
    else if (st === "notInterested") acc.notInterested++;
    memberMap.set(rep, acc);
  }
  const members = Array.from(memberMap.values()).map((m) => ({
    ...m,
    completionRate: pct(m.completed, m.meetings),
    conversionRate: pct(m.signupCompleted + m.firstTransaction, m.meetings),
  })).sort((a, b) => b.meetings - a.meetings);

  const replyTiming = {
    byHour: new Array(24).fill(0) as number[],
    byDayOfWeek: new Array(7).fill(0) as number[],
    avgLatencyHours: 0,
    totalReplies: 0,
    bestHour: -1,
    bestDay: -1,
    sources: { smartleadReplies: 0, meetings: 0 },
  };

  function industryFor(m: { contactEmail?: string; companyName?: string }): string {
    const email = String(m.contactEmail || "").trim().toLowerCase();
    if (email.includes("@")) {
      const dn = email.split("@")[1];
      const hit = domainToIndustry.get(dn);
      if (hit) return hit;
    }
    const co = String(m.companyName || "").toLowerCase().trim();
    if (co) {
      const hit = companyToIndustry.get(co);
      if (hit) return hit;
    }
    return "Unknown";
  }
  function personaFor(title: string): string {
    const t = (title || "").trim();
    if (!t) return "Other";
    for (const p of PERSONA_PATTERNS) if (p.regex.test(t)) return p.label;
    return "Other";
  }

  type TimingBucket = { byHour: number[]; byDayOfWeek: number[]; total: number };
  const newBucket = (): TimingBucket => ({ byHour: new Array(24).fill(0), byDayOfWeek: new Array(7).fill(0), total: 0 });
  const industryTiming = new Map<string, TimingBucket>();
  const personaTiming = new Map<string, TimingBucket>();
  const projectPersonaTiming = new Map<string, TimingBucket & { projectId: string; clientName: string; persona: string }>();
  const projectIdToClientName = new Map<string, string>();
  for (const s of scope) projectIdToClientName.set(s.id, s.clientName);

  for (const m of meetings) {
    const dateRaw = (m as { meetingDate?: string }).meetingDate;
    const timeRaw = (m as { meetingTime?: string }).meetingTime;
    if (!dateRaw) continue;
    const dateMs = parseDateLoose(dateRaw);
    if (dateMs == null) continue;
    const d = new Date(dateMs);
    let hour = -1;
    if (timeRaw && typeof timeRaw === "string") {
      const tm = timeRaw.trim().match(/^(\d{1,2})(?::(\d{1,2}))?\s*(am|pm)?$/i);
      if (tm) {
        let h = Number(tm[1]);
        const suffix = tm[3]?.toLowerCase();
        if (suffix === "pm" && h < 12) h += 12;
        else if (suffix === "am" && h === 12) h = 0;
        if (Number.isFinite(h) && h >= 0 && h < 24) hour = h;
      }
    }
    const dow = d.getDay();
    replyTiming.byDayOfWeek[dow]++;
    if (hour >= 0) replyTiming.byHour[hour]++;
    replyTiming.sources.meetings++;

    const mAny = m as { contactEmail?: string; companyName?: string; contactTitle?: string; projectId?: string };
    const industry = industryFor(mAny);
    const persona = personaFor(mAny.contactTitle || "");
    const iAcc = industryTiming.get(industry) || newBucket();
    iAcc.byDayOfWeek[dow]++;
    if (hour >= 0) iAcc.byHour[hour]++;
    iAcc.total++;
    industryTiming.set(industry, iAcc);
    const pAcc = personaTiming.get(persona) || newBucket();
    pAcc.byDayOfWeek[dow]++;
    if (hour >= 0) pAcc.byHour[hour]++;
    pAcc.total++;
    personaTiming.set(persona, pAcc);

    const pid = String(mAny.projectId || "").trim();
    if (pid) {
      const clientName = projectIdToClientName.get(pid) || pid;
      const ppKey = `${pid}::${persona}`;
      const ppAcc = projectPersonaTiming.get(ppKey) || { ...newBucket(), projectId: pid, clientName, persona };
      ppAcc.byDayOfWeek[dow]++;
      if (hour >= 0) ppAcc.byHour[hour]++;
      ppAcc.total++;
      projectPersonaTiming.set(ppKey, ppAcc);
    }
  }

  function bestOf(arr: number[]): number {
    const max = Math.max(...arr);
    return max > 0 ? arr.indexOf(max) : -1;
  }
  function bucketArray(map: Map<string, TimingBucket>): Array<{ label: string; total: number; byHour: number[]; byDayOfWeek: number[]; bestHour: number; bestDay: number }> {
    return Array.from(map.entries())
      .map(([label, b]) => ({ label, total: b.total, byHour: b.byHour, byDayOfWeek: b.byDayOfWeek, bestHour: bestOf(b.byHour), bestDay: bestOf(b.byDayOfWeek) }))
      .sort((a, b) => b.total - a.total);
  }
  const timingByIndustry = bucketArray(industryTiming);
  const timingByPersona = bucketArray(personaTiming);

  // Build per-project "best subject" from each project's local campaigns,
  // weighted by Smartlead reply-rate so we recommend a winning hook per client.
  type BestSubject = { subject: string; campaignName: string; replyRate: number };
  const projectBestSubject = new Map<string, BestSubject>();
  for (const s of scope) {
    let best: BestSubject | null = null;
    for (const lc of s.localCampaigns) {
      const subject = (lc.sequenceSteps || []).find((st) => (st?.subject || "").trim())?.subject?.trim();
      if (!subject) continue;
      const slId = lc.smartleadCampaignId ? String(lc.smartleadCampaignId) : "";
      const stats = slId ? perCampaignTotals.get(slId) : undefined;
      const replyRate = stats ? pct(stats.uniqueReplies, stats.sent) : 0;
      if (!best || replyRate > best.replyRate) {
        best = { subject, campaignName: lc.name, replyRate };
      }
    }
    if (best) projectBestSubject.set(s.id, best);
  }

  // Winning plays: per (client × persona) — best day/hour to hit + best-performing subject for that client.
  const winningPlays = Array.from(projectPersonaTiming.values())
    .filter((b) => b.total >= 1)
    .map((b) => {
      const bestHour = bestOf(b.byHour);
      const bestDay = bestOf(b.byDayOfWeek);
      const subj = projectBestSubject.get(b.projectId) || null;
      const confidence: "high" | "medium" | "low" = b.total >= 5 ? "high" : b.total >= 2 ? "medium" : "low";
      return {
        projectId: b.projectId,
        clientName: b.clientName,
        persona: b.persona,
        responses: b.total,
        bestHour,
        bestDay,
        recommendedSubject: subj?.subject || null,
        recommendedSubjectCampaign: subj?.campaignName || null,
        recommendedSubjectReplyRate: subj?.replyRate ?? null,
        confidence,
      };
    })
    .sort((a, b) => b.responses - a.responses || b.clientName.localeCompare(a.clientName))
    .slice(0, 30);

  const subjectStats = new Map<string, { subject: string; sent: number; opened: number; replied: number; campaigns: Set<string> }>();
  if (apiKeyConfigured && allSmartleadIds.length > 0) {
    const slIdsForStats = allSmartleadIds.slice(0, projectId ? 6 : 3);
    const STATS_PAGES = projectId ? 3 : 2;
    const PAGE = 100;
    let latencySum = 0;
    let latencyCount = 0;

    await withTimeout(Promise.all(slIdsForStats.map(async (campId) => {
      const camp = perCampaignTotals.get(campId);
      const campaignName = camp?.name || `Campaign #${campId}`;
      for (let page = 0; page < STATS_PAGES; page++) {
        const resp = await withTimeout(fetchCampaignStatistics(campId, { limit: PAGE, offset: page * PAGE }), 4_000, null).catch(() => null);
        const rows = resp?.data || [];
        if (!rows || rows.length === 0) break;
        for (const row of rows) {
          const replyTime = row.reply_time;
          if (replyTime) {
            const rt = new Date(replyTime);
            if (Number.isFinite(rt.getTime())) {
              replyTiming.byHour[rt.getHours()]++;
              replyTiming.byDayOfWeek[rt.getDay()]++;
              replyTiming.totalReplies++;
              if (row.sent_time) {
                const st = new Date(row.sent_time);
                if (Number.isFinite(st.getTime())) {
                  const lat = (rt.getTime() - st.getTime()) / 3_600_000;
                  if (lat >= 0 && lat < 24 * 90) { latencySum += lat; latencyCount++; }
                }
              }
            }
          }
          const rawSubj = String(row.email_subject || "").trim();
          const subj = normalizeSubject(rawSubj);
          if (subj) {
            const key = subj.toLowerCase();
            const acc = subjectStats.get(key) || { subject: subj, sent: 0, opened: 0, replied: 0, campaigns: new Set<string>() };
            if (row.sent_time) acc.sent++;
            if (row.open_time) acc.opened++;
            if (row.reply_time) acc.replied++;
            acc.campaigns.add(campaignName);
            subjectStats.set(key, acc);
          }
        }
        if (rows.length < PAGE) break;
      }
    })), projectId ? 18_000 : 12_000, []);

    if (latencyCount > 0) replyTiming.avgLatencyHours = Math.round((latencySum / latencyCount) * 10) / 10;
  }

  const hourMax = Math.max(...replyTiming.byHour);
  const dayMax = Math.max(...replyTiming.byDayOfWeek);
  replyTiming.bestHour = hourMax > 0 ? replyTiming.byHour.indexOf(hourMax) : -1;
  replyTiming.bestDay = dayMax > 0 ? replyTiming.byDayOfWeek.indexOf(dayMax) : -1;
  replyTiming.totalReplies = replyTiming.sources.smartleadReplies + replyTiming.sources.meetings;

  const topSubjects = Array.from(subjectStats.values())
    .filter((s) => s.sent >= 3)
    .map((s) => ({
      subject: s.subject,
      sent: s.sent,
      opened: s.opened,
      replied: s.replied,
      openRate: pct(s.opened, s.sent),
      replyRate: pct(s.replied, s.sent),
      campaigns: Array.from(s.campaigns),
    }))
    .sort((a, b) => b.replyRate - a.replyRate || b.sent - a.sent)
    .slice(0, 15);

  const weeks = Math.min(12, Math.max(4, Math.ceil(days / 7)));
  const weeklyTrend = {
    labels: [] as string[],
    sent: new Array(weeks).fill(0) as number[],
    opens: new Array(weeks).fill(0) as number[],
    replies: new Array(weeks).fill(0) as number[],
    meetings: new Array(weeks).fill(0) as number[],
  };
  for (let w = 0; w < weeks; w++) {
    const start = new Date(today);
    start.setDate(start.getDate() - (weeks - 1 - w) * 7);
    weeklyTrend.labels.push(`${MONTHS[start.getMonth()]} ${start.getDate()}`);
  }
  trend.sent.forEach((v, i) => {
    const dayDate = new Date(from);
    dayDate.setDate(dayDate.getDate() + i);
    const wIdx = Math.floor((dayDate.getTime() - (today.getTime() - (weeks - 1) * 7 * 86_400_000)) / (7 * 86_400_000));
    if (wIdx >= 0 && wIdx < weeks) {
      weeklyTrend.sent[wIdx] += v;
      weeklyTrend.opens[wIdx] += trend.opens[i];
      weeklyTrend.replies[wIdx] += trend.replies[i];
      weeklyTrend.meetings[wIdx] += trend.meetings[i];
    }
  });

  return {
    projectId: projectId || null,
    projectName,
    range,
    days,
    from: isoDay(from),
    to: isoDay(today),
    kpis,
    trend,
    weeklyTrend,
    repliesByOutcome,
    meetingsByOutcome,
    atAGlance,
    topCampaigns,
    topAngles,
    campaignsFull,
    accountsBreakdown,
    leadsFunnel,
    leadsByCompany: Array.from(companyCounts.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 12),
    personas,
    meetingsList,
    meetingsConversion,
    stories,
    members,
    replyTiming,
    topSubjects,
    smartleadConfigured: apiKeyConfigured,
    campaignsTracked: allSmartleadIds.length,
    campaignsTotal: allSmartleadIdsRaw.length,
    truncated,
    clientNameFilter: clientNameFilter || null,
    availableClients: await Project.distinct("clientName").then((arr) => (arr as string[]).filter(Boolean).sort()).catch(() => []),
    timingByIndustry,
    timingByPersona,
    winningPlays,
  };
  });
  return NextResponse.json({ ...(payload as Record<string, unknown>), _stale: stale, _computedAt: computedAt });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
