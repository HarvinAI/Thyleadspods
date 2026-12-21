import * as XLSX from "xlsx";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import ProjectAccount from "@/lib/models/project-account";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountLeadLink from "@/lib/models/account-lead-link";
import InboxThread from "@/lib/models/inbox-thread";
import ClientCampaign from "@/lib/models/client-campaign";
import ClientDetail from "@/lib/models/client-detail";
import CampaignEnrolment from "@/lib/models/campaign-enrolment";
import { normalizeDomain, normalizeCompanyName } from "@/lib/accounts-domain";
import { normalizeCategory } from "@/lib/lead-status";
import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { cleanCompanyName, cleanPersonName } from "@/lib/enterprise/normalize";
import { markStale } from "@/lib/enterprise/db-warm";
import { invalidateShared, invalidatedAfter, lockShared, readShared, unlockShared, writeShared } from "@/lib/enterprise/shared-book";
import { capMap, guardMap, relieve } from "@/lib/mem-guard";

export type AccountStage = "Not Started" | "In Sequence" | "In Campaign" | "Engaged" | "Meeting Booked";
export const ACCOUNT_STAGES: AccountStage[] = ["Not Started", "In Sequence", "In Campaign", "Engaged", "Meeting Booked"];

export type ActivityKind = "email" | "opened" | "linkedin" | "reply" | "meeting" | "call" | "campaign" | "";

export type SdrAccountRow = {
  projectId: string;
  clientName: string;
  domain: string;
  name: string;
  industry: string;
  location: string;
  country: string;
  employees: string;
  employeeCount: number;
  revenue: string;
  sizeBucket: string;
  tech: string[];
  fit: number | null;
  stage: AccountStage;
  activity: { kind: ActivityKind; text: string; at: string | null };
  leads: number;
  priority: boolean;
  verified: boolean;
  addedAt: string | null;
  engagedAt: string | null;
};

export type LeadStatus = "New" | "Contacted" | "Engaged" | "Interested" | "Not Interested" | "Meeting Booked";
export const LEAD_STATUSES: LeadStatus[] = ["New", "Contacted", "Engaged", "Interested", "Not Interested", "Meeting Booked"];

export type SdrLeadRow = {
  id: string;
  projectId: string;
  name: string;
  email: string;
  title: string;
  accountName: string;
  accountDomain: string;
  industry: string;
  location: string;
  country: string;
  linkedin: string;
  phone: string;
  status: LeadStatus;
  statusAt: string | null;
  owner: string;
  ownerIsMe: boolean;
  source: string;
  addedAt: string | null;
  inCampaign: boolean;
};

export type CampaignTarget = { projectId: string; id: string; name: string; status: string };

const SIZE_BUCKETS: Array<{ label: string; max: number }> = [
  { label: "1–50", max: 50 },
  { label: "51–200", max: 200 },
  { label: "201–500", max: 500 },
  { label: "501–1,000", max: 1000 },
  { label: "1,001–5,000", max: 5000 },
  { label: "5,001–10,000", max: 10000 },
  { label: "10,000+", max: Number.POSITIVE_INFINITY },
];
export const SIZE_ORDER = [...SIZE_BUCKETS.map((b) => b.label), "Unknown"];

export function parseHeadcount(raw: string): number {
  const s = String(raw || "").toLowerCase().replace(/,/g, "");
  const m = s.match(/(\d+(?:\.\d+)?)\s*(k|m)?/);
  if (!m) return 0;
  let n = Number(m[1]);
  if (m[2] === "k") n *= 1000;
  if (m[2] === "m") n *= 1_000_000;
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export function sizeBucketOf(raw: string): string {
  const n = parseHeadcount(raw);
  if (!n) return "Unknown";
  const s = String(raw || "");
  const upper = /[-–]\s*([\d,]+)/.exec(s);
  const probe = upper ? Math.max(n, Number(upper[1].replace(/,/g, "")) || n) : n;
  const mid = upper ? Math.round((n + probe) / 2) : /\+/.test(s) ? n + 1 : n;
  return (SIZE_BUCKETS.find((b) => mid <= b.max) || SIZE_BUCKETS[SIZE_BUCKETS.length - 1]).label;
}

function pickExtra(extras: Record<string, unknown>, patterns: RegExp[], exclude?: RegExp): string {
  const keys = Object.keys(extras || {});
  for (const p of patterns) {
    for (const k of keys) {
      if (exclude && exclude.test(k)) continue;
      if (!p.test(k)) continue;
      const v = String(extras[k] ?? "").trim();
      if (v) return v;
    }
  }
  return "";
}

const COUNTRIES = [
  "India", "United States", "USA", "United Kingdom", "UK", "Canada", "Australia", "Germany", "France", "Singapore",
  "United Arab Emirates", "UAE", "Netherlands", "Spain", "Italy", "Japan", "China", "Brazil", "Mexico", "Ireland",
  "Sweden", "Switzerland", "Israel", "Indonesia", "Malaysia", "Philippines", "Vietnam", "Thailand", "Saudi Arabia",
  "South Africa", "Nigeria", "Kenya", "Egypt", "New Zealand", "Denmark", "Norway", "Finland", "Poland", "Belgium",
  "Austria", "Portugal", "Hong Kong", "South Korea", "Korea", "Bangladesh", "Sri Lanka", "Pakistan", "Nepal", "Qatar",
];
const COUNTRY_ALIAS: Record<string, string> = { usa: "United States", us: "United States", uk: "United Kingdom", uae: "United Arab Emirates", korea: "South Korea" };
const INDIA_CITIES = /\b(bangalore|bengaluru|mumbai|delhi|new delhi|gurgaon|gurugram|noida|pune|hyderabad|chennai|kolkata|ahmedabad|jaipur|kochi|chandigarh|indore)\b/i;
const US_HINT = /\b(san francisco|new york|seattle|austin|boston|chicago|los angeles|redmond|palo alto|mountain view|[A-Z]{2}\s*\d{5})\b/i;

export function countryOf(location: string): string {
  const s = String(location || "").trim();
  if (!s) return "";
  const low = s.toLowerCase();
  for (const c of COUNTRIES) {
    const re = new RegExp(`(^|[^a-z])${c.toLowerCase().replace(/\s+/g, "\\s+")}([^a-z]|$)`);
    if (re.test(low)) return COUNTRY_ALIAS[c.toLowerCase()] || c;
  }
  if (INDIA_CITIES.test(s)) return "India";
  if (US_HINT.test(s)) return "United States";
  const last = s.split(",").map((p) => p.trim()).filter(Boolean).pop() || "";
  return COUNTRY_ALIAS[last.toLowerCase()] || "";
}

function iso(d: unknown): string | null {
  if (!d) return null;
  const t = new Date(d as string).getTime();
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null;
}

function later(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

function emailDomain(email: string): string {
  const at = email.indexOf("@");
  return at < 0 ? "" : normalizeDomain(email.slice(at + 1));
}

const TTL_MS = 3 * 60_000;
const INV_CHECK_MS = 2_000;
const INV_CHECKED = new Map<string, number>();
const STALE_MS = 24 * 60 * 60_000;
const CACHE = guardMap("sdrBook", new Map<string, { at: number; value: unknown }>());
const LOADING = new Map<string, Promise<unknown>>();

function reload<T>(key: string, load: () => Promise<T>): Promise<T> {
  const running = LOADING.get(key);
  if (running) return running as Promise<T>;
  const started = Date.now();
  const p = load().then((value) => {
    CACHE.delete(key);
    CACHE.set(key, { at: started, value });
    capMap(CACHE, 40);
    relieve();
    void writeShared(key, started, value);
    return value;
  }).finally(() => { LOADING.delete(key); });
  LOADING.set(key, p);
  return p;
}

const SHARED_READS = new Map<string, Promise<{ at: number; value: unknown } | null>>();
const REFRESHING = new Set<string>();

function sharedOnce(key: string, newerThan = 0): Promise<{ at: number; value: unknown } | null> {
  const running = SHARED_READS.get(key);
  if (running) return running;
  const p = readShared<unknown>(key, newerThan).finally(() => SHARED_READS.delete(key));
  SHARED_READS.set(key, p);
  return p;
}

function refresh<T>(key: string, load: () => Promise<T>) {
  if (REFRESHING.has(key) || LOADING.has(key)) return;
  REFRESHING.add(key);
  (async () => {
    if (await lockShared(key)) {
      try { await reload(key, load); } finally { await unlockShared(key); }
      return;
    }
    const s = await sharedOnce(key, CACHE.get(key)?.at || 0);
    const cur = CACHE.get(key);
    if (s && (!cur || s.at > cur.at)) { CACHE.set(key, { at: s.at, value: s.value }); relieve(); }
  })().catch(() => undefined).finally(() => REFRESHING.delete(key));
}

async function dropIfInvalidated(key: string) {
  const hit = CACHE.get(key);
  if (!hit) return;
  const last = INV_CHECKED.get(key) || 0;
  if (Date.now() - last < INV_CHECK_MS) return;
  INV_CHECKED.set(key, Date.now());
  capMap(INV_CHECKED, 200);
  if (await invalidatedAfter(key, hit.at)) CACHE.delete(key);
}

export async function cachedBook<T>(key: string, fresh: boolean, load: () => Promise<T>, stale = false, ttlMs = TTL_MS): Promise<T> {
  if (!fresh) await dropIfInvalidated(key);
  let hit = CACHE.get(key);
  if (!fresh && !hit && !LOADING.has(key)) {
    const s = await sharedOnce(key);
    if (s && !CACHE.has(key)) { CACHE.set(key, { at: s.at, value: s.value }); relieve(); }
    hit = CACHE.get(key);
  }
  if (!fresh && hit) {
    const age = Date.now() - hit.at;
    if (age < ttlMs) return hit.value as T;
    if (stale && age < STALE_MS) { refresh(key, load); markStale(); return hit.value as T; }
  }
  return reload(key, load);
}


export function invalidateSdrBook(identity: SdrIdentity) {
  const pids = new Set(identity.projectIds);
  for (const k of Array.from(CACHE.keys())) {
    const parts = k.split(":");
    const keyPids = (parts[1] || "").split(",").filter(Boolean);
    if (k.endsWith(`:${identity.email}`) || keyPids.some((p) => pids.has(p))) CACHE.delete(k);
  }
  void invalidateShared(identity.projectIds);
}

type ThreadDoc = { leadEmail?: string; category?: string; lastReplyAt?: Date | null };
type MeetingDoc = { projectId?: string; companyName?: string; contactEmail?: string; meetingDate?: string; createdAt?: Date | null };
type EnrolDoc = { email?: string; status?: string; lastSentAt?: Date | null; harvinId?: string };

async function engagementFor(projectIds: string[]) {
  const [projects, campaigns] = await Promise.all([
    Project.find({ id: { $in: projectIds } }).select("id smartleadCampaignIds").lean<Array<{ id: string; smartleadCampaignIds?: Array<string | number> }>>(),
    ClientCampaign.find({ projectId: { $in: projectIds }, archived: { $ne: true } })
      .select("id projectId name status smartleadCampaignId activeProvider")
      .lean<Array<{ id: string; projectId: string; name: string; status?: string; smartleadCampaignId?: number | null; activeProvider?: string }>>(),
  ]);
  const ids = new Set<number>();
  for (const p of projects) for (const c of p.smartleadCampaignIds || []) { const n = Number(c); if (Number.isFinite(n) && n > 0) ids.add(n); }
  for (const c of campaigns) if (c.smartleadCampaignId) ids.add(Number(c.smartleadCampaignId));
  const [threads, meetings, enrolments] = await Promise.all([
    ids.size > 0
      ? InboxThread.find({ campaignId: { $in: Array.from(ids) } }).select("leadEmail category lastReplyAt").lean<ThreadDoc[]>()
      : Promise.resolve([] as ThreadDoc[]),
    ClientDetail.find({ projectId: { $in: projectIds } }).select("projectId companyName contactEmail meetingDate createdAt").lean<MeetingDoc[]>(),
    CampaignEnrolment.find({ projectId: { $in: projectIds } }).select("email status lastSentAt harvinId").lean<EnrolDoc[]>(),
  ]);
  const activeCampaignIds = new Set<string>();
  for (const c of campaigns) {
    if ((c.status || "").toLowerCase() === "active") {
      activeCampaignIds.add(c.id);
      if (c.smartleadCampaignId) activeCampaignIds.add(String(c.smartleadCampaignId));
    }
  }
  const targets: CampaignTarget[] = campaigns
    .filter((c) => c.smartleadCampaignId && c.activeProvider !== "instantly")
    .map((c) => ({ projectId: c.projectId, id: String(c.smartleadCampaignId), name: c.name, status: (c.status || "").toLowerCase() }));
  return { threads, meetings, enrolments, activeCampaignIds, targets };
}

function classifyReply(category: string): { lead: LeadStatus | null; positive: boolean } {
  const k = normalizeCategory(category).key;
  if (k === "meeting") return { lead: "Meeting Booked", positive: true };
  if (k === "interested") return { lead: "Interested", positive: true };
  if (k === "not_interested" || k === "dnc") return { lead: "Not Interested", positive: false };
  if (k === "ooo" || k === "bounced") return { lead: null, positive: false };
  return { lead: "Engaged", positive: true };
}

export type AccountBook = { rows: SdrAccountRow[]; targets: CampaignTarget[] };

export function loadAccountBook(identity: SdrIdentity, fresh = false, stale = false): Promise<AccountBook> {
  return cachedBook(`acct:${identity.projectIds.join(",")}:${identity.email}`, fresh, async () => {
    if (identity.projectIds.length === 0) return { rows: [], targets: [] };
    await connectDB();
    const pids = identity.projectIds;
    const [docs, sheets, eng] = await Promise.all([
      ProjectAccount.find({ projectId: { $in: pids }, dnc: { $ne: true }, junk: { $ne: true } })
        .select("projectId domain company extras tags leadCount score verified campaignIds campaignNames inCampaignAt importedAt createdAt")
        .lean<Array<{
          projectId: string; domain: string; company?: string; extras?: Record<string, unknown>; tags?: string[]; leadCount?: number;
          score?: number | null; verified?: boolean; campaignIds?: string[]; inCampaignAt?: Date | null; importedAt?: Date | null; createdAt?: Date | null;
        }>>(),
      AccountsSheet.find({ projectId: { $in: pids } }).select("projectId accountTags").lean<Array<{ projectId: string; accountTags?: Record<string, string[]> }>>(),
      engagementFor(pids),
    ]);
    const tagsByProject = new Map(sheets.map((s) => [s.projectId, s.accountTags || null]));
    const clientName = new Map(identity.projects.map((p) => [p.id, p.clientName]));

    const replyByDomain = new Map<string, { at: string | null; positiveAt: string | null; positive: boolean }>();
    for (const t of eng.threads) {
      const dom = emailDomain(String(t.leadEmail || "").toLowerCase());
      if (!dom) continue;
      const c = classifyReply(t.category || "");
      const at = iso(t.lastReplyAt);
      const cur = replyByDomain.get(dom) || { at: null, positiveAt: null, positive: false };
      cur.at = later(cur.at, at);
      if (c.positive) { cur.positive = true; cur.positiveAt = later(cur.positiveAt, at); }
      replyByDomain.set(dom, cur);
    }
    const meetingByDomain = new Map<string, { date: string; at: string | null }>();
    const meetingByCompany = new Map<string, { date: string; at: string | null }>();
    for (const m of eng.meetings) {
      const rec = { date: String(m.meetingDate || ""), at: iso(m.createdAt) || (m.meetingDate ? iso(`${m.meetingDate}T09:00:00`) : null) };
      const dom = emailDomain(String(m.contactEmail || "").toLowerCase());
      const keep = (map: Map<string, { date: string; at: string | null }>, k: string) => {
        if (!k) return;
        const prev = map.get(k);
        if (!prev || (rec.at || "") > (prev.at || "")) map.set(k, rec);
      };
      keep(meetingByDomain, dom);
      keep(meetingByCompany, normalizeCompanyName(String(m.companyName || "")));
    }
    const sentByDomain = new Map<string, { at: string | null; inSequence: boolean }>();
    for (const e of eng.enrolments) {
      const dom = emailDomain(String(e.email || "").toLowerCase());
      if (!dom) continue;
      const cur = sentByDomain.get(dom) || { at: null, inSequence: false };
      cur.at = later(cur.at, iso(e.lastSentAt));
      if (e.status === "in_sequence" || e.lastSentAt) cur.inSequence = true;
      sentByDomain.set(dom, cur);
    }

    const rows: SdrAccountRow[] = docs.map((d) => {
      const ex = (d.extras || {}) as Record<string, unknown>;
      const domain = normalizeDomain(d.domain);
      const industry = pickExtra(ex, [/^industry$/i, /industry/i, /sector/i, /vertical/i, /^category$/i]);
      const location = pickExtra(ex, [/^location$/i, /headquarter/i, /^hq$/i, /location/i, /country/i, /^city$/i, /geography/i, /^geo$/i, /region/i]);
      const employees = pickExtra(ex, [/^employees?$/i, /employee.?(size|count|range)/i, /headcount/i, /company.?size/i, /^size$/i, /employees?/i]);
      const revenue = pickExtra(ex, [/revenue/i, /turnover/i, /^arr$/i]);
      const techRaw = pickExtra(ex, [/tech.?stack/i, /technolog/i, /^tech/i, /tools?$/i]);
      const tech = Array.from(new Set(techRaw.split(/[,;|/]+/).map((t) => t.trim()).filter((t) => t && t.length <= 40)));
      const fitRaw = pickExtra(ex, [/fit.?score/i, /icp.?fit/i, /^fit$/i]);
      const fitNum = Number(String(fitRaw).replace(/[^0-9.]/g, ""));
      const fit = d.score && d.score > 0 ? Math.round(d.score) : fitRaw && Number.isFinite(fitNum) && fitNum > 0 ? Math.round(fitNum) : null;
      const tagMap = tagsByProject.get(d.projectId);
      const tags = tagMap ? (tagMap[domain] || tagMap[d.domain] || []) : (d.tags || []);
      const priority = tags.some((t) => String(t).toLowerCase() === "priority");

      const reply = replyByDomain.get(domain);
      const meeting = meetingByDomain.get(domain) || meetingByCompany.get(normalizeCompanyName(d.company || ""));
      const sent = sentByDomain.get(domain);
      const campaignIds = (d.campaignIds || []).map(String);
      const inCampaign = campaignIds.length > 0 || !!d.inCampaignAt;
      const activeSeq = campaignIds.some((c) => eng.activeCampaignIds.has(c)) || !!sent?.inSequence;
      const stage: AccountStage = meeting ? "Meeting Booked"
        : reply?.positive ? "Engaged"
          : activeSeq ? "In Sequence"
            : inCampaign ? "In Campaign"
              : "Not Started";

      const events: Array<{ kind: ActivityKind; text: string; at: string | null }> = [];
      if (meeting) {
        const md = meeting.date ? new Date(`${meeting.date}T00:00:00`) : null;
        const label = md && Number.isFinite(md.getTime()) ? md.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
        events.push({ kind: "meeting", text: label ? `Meeting on ${label}` : "Meeting booked", at: meeting.at });
      }
      if (reply?.at) events.push({ kind: "reply", text: "Replied to email", at: reply.at });
      if (sent?.at) events.push({ kind: "email", text: "Email sent", at: sent.at });
      if (d.inCampaignAt) events.push({ kind: "campaign", text: "Added to campaign", at: iso(d.inCampaignAt) });
      const activity = events.filter((e) => e.at).sort((a, b) => (b.at || "").localeCompare(a.at || ""))[0] || { kind: "" as ActivityKind, text: "", at: null };

      return {
        projectId: d.projectId,
        clientName: clientName.get(d.projectId) || d.projectId,
        domain,
        name: cleanCompanyName(d.company || "") || domain,
        industry,
        location,
        country: countryOf(location),
        employees,
        employeeCount: parseHeadcount(employees),
        revenue,
        sizeBucket: sizeBucketOf(employees),
        tech,
        fit,
        stage,
        activity,
        leads: d.leadCount || 0,
        priority,
        verified: !!d.verified,
        addedAt: iso(d.importedAt) || iso(d.createdAt),
        engagedAt: reply?.positiveAt || (meeting ? meeting.at : null),
      };
    });
    return { rows, targets: eng.targets };
  }, stale);
}

export type LeadBook = { rows: SdrLeadRow[]; targets: CampaignTarget[] };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function loadLeadBook(identity: SdrIdentity, fresh = false, stale = false): Promise<LeadBook> {
  return cachedBook(`lead:${identity.projectIds.join(",")}:${identity.email}`, fresh, async () => {
    if (identity.projectIds.length === 0) return { rows: [], targets: [] };
    await connectDB();
    const pids = identity.projectIds;
    const [sheets, links, accounts, eng] = await Promise.all([
      LeadsSheet.find({ projectId: { $in: pids } }).select("projectId rows source").lean<Array<{ projectId: string; rows?: Array<{ id: string; extras?: Record<string, unknown>; importedAt?: Date | null }>; source?: string }>>(),
      AccountLeadLink.find({ projectId: { $in: pids } }).select("projectId leadRowId email accountDomain campaignIds inCampaignAt addedAt createdAt").lean<Array<{ projectId: string; leadRowId?: string; email?: string; accountDomain?: string; campaignIds?: string[]; inCampaignAt?: Date | null; addedAt?: Date | null; createdAt?: Date | null }>>(),
      ProjectAccount.find({ projectId: { $in: pids } }).select("projectId domain company extras").lean<Array<{ projectId: string; domain: string; company?: string; extras?: Record<string, unknown> }>>(),
      engagementFor(pids),
    ]);
    const linkByEmail = new Map<string, (typeof links)[number]>();
    const linkByRow = new Map<string, (typeof links)[number]>();
    for (const l of links) {
      if (l.email) linkByEmail.set(`${l.projectId}|${l.email.toLowerCase()}`, l);
      if (l.leadRowId) linkByRow.set(`${l.projectId}|${l.leadRowId}`, l);
    }
    const acctByDomain = new Map<string, (typeof accounts)[number]>();
    for (const a of accounts) acctByDomain.set(`${a.projectId}|${normalizeDomain(a.domain)}`, a);

    const replyByEmail = new Map<string, { status: LeadStatus | null; at: string | null }>();
    for (const t of eng.threads) {
      const em = String(t.leadEmail || "").toLowerCase();
      if (!em) continue;
      const at = iso(t.lastReplyAt);
      const prev = replyByEmail.get(em);
      if (prev && (prev.at || "") > (at || "")) continue;
      replyByEmail.set(em, { status: classifyReply(t.category || "").lead, at });
    }
    const meetingByEmail = new Map<string, string | null>();
    for (const m of eng.meetings) {
      const em = String(m.contactEmail || "").toLowerCase().trim();
      if (!em) continue;
      meetingByEmail.set(em, iso(m.createdAt) || (m.meetingDate ? iso(`${m.meetingDate}T09:00:00`) : null));
    }
    const sentByEmail = new Map<string, string | null>();
    for (const e of eng.enrolments) {
      const em = String(e.email || "").toLowerCase();
      if (em) sentByEmail.set(em, later(sentByEmail.get(em) ?? null, iso(e.lastSentAt)));
    }

    const me = identity.name.toLowerCase();
    const rows: SdrLeadRow[] = [];
    const seen = new Set<string>();
    for (const sheet of sheets) {
      const sourceLabel = sheet.source === "sheet" || sheet.source === "google" ? "Google Sheet" : "Import";
      for (const r of sheet.rows || []) {
        const ex = (r.extras || {}) as Record<string, unknown>;
        let email = pickExtra(ex, [/^email$/i, /email/i]).toLowerCase();
        if (!EMAIL_RE.test(email)) {
          email = "";
          for (const v of Object.values(ex)) { const s = String(v || "").trim(); if (EMAIL_RE.test(s)) { email = s.toLowerCase(); break; } }
        }
        const first = pickExtra(ex, [/^first.?name$/i]);
        const last = pickExtra(ex, [/^last.?name$/i]);
        const name = pickExtra(ex, [/^full.?name$/i, /^name$/i, /lead.?name/i, /contact.?name/i]) || `${first} ${last}`.trim() || email;
        if (!name && !email) continue;
        const dedupe = `${sheet.projectId}|${email || name.toLowerCase()}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        const link = (email && linkByEmail.get(`${sheet.projectId}|${email}`)) || linkByRow.get(`${sheet.projectId}|${r.id}`);
        const rawDomain = pickExtra(ex, [/^domain$/i, /^website$/i, /company.?domain/i, /website/i]);
        const accountDomain = normalizeDomain(link?.accountDomain || rawDomain || (email ? email.split("@")[1] : ""));
        const acct = acctByDomain.get(`${sheet.projectId}|${accountDomain}`);
        const aex = (acct?.extras || {}) as Record<string, unknown>;
        const location = pickExtra(ex, [/^location$/i, /^city$/i, /country/i, /location/i, /geography/i, /region/i], /company/i)
          || pickExtra(aex, [/^location$/i, /headquarter/i, /location/i, /country/i, /^city$/i, /geography/i]);
        const linkedin = pickExtra(ex, [/contact.?linkedin/i, /^linkedin/i, /linkedin/i], /company/i);
        const phone = pickExtra(ex, [/phone/i, /mobile/i, /contact.?number/i, /^number$/i]);
        const owner = pickExtra(ex, [/lead.?owner/i, /^owner$/i, /assigned/i, /^sdr$/i])
          || (identity.head ? identity.projects.find((p) => p.id === sheet.projectId)?.clientName || identity.name : identity.name);
        const source = pickExtra(ex, [/lead.?source/i, /^source$/i]) || sourceLabel;

        const meetingAt = email ? meetingByEmail.get(email) : undefined;
        const reply = email ? replyByEmail.get(email) : undefined;
        const sentAt = email ? sentByEmail.get(email) : undefined;
        const inCampaign = (link?.campaignIds || []).length > 0 || !!link?.inCampaignAt || sentAt !== undefined;
        let status: LeadStatus = "New";
        let statusAt: string | null = null;
        if (meetingAt !== undefined) { status = "Meeting Booked"; statusAt = meetingAt; }
        else if (reply?.status) { status = reply.status; statusAt = reply.at; }
        else if (inCampaign) { status = "Contacted"; statusAt = sentAt || iso(link?.inCampaignAt); }

        rows.push({
          id: `${sheet.projectId}:${r.id}`,
          projectId: sheet.projectId,
          name: (name ? cleanPersonName(name) : "") || email,
          email,
          title: pickExtra(ex, [/^job.?title$/i, /^title$/i, /designation/i, /position/i, /title/i]),
          accountName: cleanCompanyName(acct?.company || pickExtra(ex, [/^company.?name$/i, /^company$/i, /organi[sz]ation/i, /account/i], /linkedin|domain/i) || "") || accountDomain,
          accountDomain,
          industry: pickExtra(aex, [/^industry$/i, /industry/i, /sector/i, /vertical/i, /^category$/i]) || pickExtra(ex, [/industry/i, /sector/i]),
          location,
          country: countryOf(location),
          linkedin,
          phone,
          status,
          statusAt,
          owner,
          ownerIsMe: owner.toLowerCase() === me || owner.toLowerCase() === identity.email,
          source,
          addedAt: iso(r.importedAt) || iso(link?.addedAt) || iso(link?.createdAt),
          inCampaign,
        });
      }
    }
    return { rows, targets: eng.targets };
  }, stale);
}

export async function leadSheetExtras(rows: Array<{ id: string; projectId: string }>): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>();
  const byProject = new Map<string, Set<string>>();
  for (const r of rows) {
    const i = r.id.indexOf(":");
    if (i <= 0) continue;
    const ids = byProject.get(r.projectId) || new Set<string>();
    ids.add(r.id.slice(i + 1));
    byProject.set(r.projectId, ids);
  }
  if (byProject.size === 0) return out;
  await connectDB();
  for (const [projectId, ids] of byProject) {
    const sheets = await LeadsSheet.find({ projectId }).select("projectId rows.id rows.extras").lean<Array<{ projectId: string; rows?: Array<{ id: string; extras?: Record<string, unknown> }> }>>();
    for (const sheet of sheets) for (const r of sheet.rows || []) {
      const k = `${projectId}:${r.id}`;
      if (ids.has(r.id) && !out.has(k)) out.set(k, r.extras || {});
    }
  }
  return out;
}

export function csvOf(head: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [head, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

export function singleRowWorkbook(row: Record<string, string>, fileName: string): File {
  const ws = XLSX.utils.json_to_sheet([row]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new File([new Uint8Array(buf)], fileName, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function countBy<T>(rows: T[], keyOf: (r: T) => string | string[]): Array<{ value: string; count: number }> {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = keyOf(r);
    for (const v of Array.isArray(k) ? k : [k]) {
      if (!v) continue;
      m.set(v, (m.get(v) || 0) + 1);
    }
  }
  return Array.from(m.entries()).map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}
