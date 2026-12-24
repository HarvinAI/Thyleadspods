import { connectDB } from "@/lib/mongodb";
import ProjectAccount from "@/lib/models/project-account";
import IcpProfile from "@/lib/models/icp-profile";
import TalAccount from "@/lib/models/tal-account";
import DataBuildingActivity from "@/lib/models/data-building-activity";
import { normalizeDomain } from "@/lib/accounts-domain";
import { cachedBook, loadAccountBook, type SdrAccountRow } from "@/lib/enterprise/sdr-book";
import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import {
  normalizeBusinessModel, parseAmount, priorityFor, scoreAccount, splitLocations, staffMinPct,
  type AccountFacts, type FitResult, type IcpProfileDto, type IcpRule, type TalState,
} from "@/lib/enterprise/data-building-rules";

export type UniverseEntry = {
  key: string;
  row: SdrAccountRow;
  facts: AccountFacts;
  extra: { founded: string; linkedin: string; website: string; description: string; aiScore: number | null; aiReason: string; aiAt: string };
  raw: Record<string, unknown>;
  territory: string;
  signals: number;
  signalScore: number | null;
  category: string;
  funding: string;
  hq: string;
};

export type ProfileDoc = {
  id: string; companyId: string; name: string; description?: string; industries?: string[]; locations?: string[]; staffLocations?: string[]; excludeStaffLocations?: string[]; staffMinPct?: number | null; excludeLocations?: string[]; locationMode?: string;
  sizeMin?: number | null; sizeMax?: number | null; revenueMin?: number | null; revenueMax?: number | null;
  technologies?: string[]; businessModel?: string; rules?: IcpRule[]; status?: "active" | "paused";
  titles?: string[]; customerProfile?: string; fundingStages?: string[]; mauMin?: number | null; mauMax?: number | null; storesMin?: number | null; storesMax?: number | null; categories?: string[];
  createdBy?: string; createdByName?: string; createdAt?: Date; updatedAt?: Date; generatedAt?: Date | null;
  counts?: { analysed?: number; relevant?: number; review?: number; notRelevant?: number };
};

export type TalDoc = {
  companyId: string; projectId: string; domain: string; name?: string; profileId?: string; score?: number;
  confidence?: "High" | "Medium" | "Low"; status?: "relevant" | "review" | "not_relevant"; outcomes?: FitResult["outcomes"];
  missing?: string[]; state?: TalState; priority?: "high" | "medium" | "low"; source?: string;
  addedToTalAt?: Date | null; addedToTalBy?: string; stateNote?: string; scoredAt?: Date | null; createdAt?: Date; updatedAt?: Date;
  ownerName?: string; ownerEmail?: string; assignedAt?: Date | null;
};

export const keyOf = (projectId: string, domain: string) => `${projectId}|${normalizeDomain(domain)}`;

function pick(extras: Record<string, unknown>, patterns: RegExp[], exclude?: RegExp): string {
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

function employeesOf(raw: string): number | null {
  return parseAmount(raw, false);
}

export async function loadUniverse(me: SdrIdentity, fresh = false, opts: { only?: (projectId: string, domain: string) => boolean; stale?: boolean } = {}): Promise<Map<string, UniverseEntry>> {
  if (me.projectIds.length === 0) return new Map();
  const all = await cachedBook(`uni:${me.projectIds.join(",")}:${me.email}`, fresh, () => buildUniverse(me, fresh, !!opts.stale), !!opts.stale);
  if (!opts.only) return all;
  const out = new Map<string, UniverseEntry>();
  for (const [k, u] of all) if (opts.only(u.row.projectId, normalizeDomain(u.row.domain))) out.set(k, u);
  return out;
}

async function buildUniverse(me: SdrIdentity, fresh: boolean, stale: boolean): Promise<Map<string, UniverseEntry>> {
  const out = new Map<string, UniverseEntry>();
  await connectDB();
  const [book, docs] = await Promise.all([
    loadAccountBook(me, fresh, stale),
    ProjectAccount.find({ projectId: { $in: me.projectIds }, dnc: { $ne: true }, junk: { $ne: true } })
      .select("projectId domain extras score signals signalScore")
      .lean<Array<{ projectId: string; domain: string; extras?: Record<string, unknown>; score?: number | null; signals?: Record<string, { detected?: boolean }> | null; signalScore?: number | null }>>(),
  ]);
  const extrasByKey = new Map<string, { extras: Record<string, unknown>; score: number | null; signals: number; signalScore: number | null }>();
  for (const d of docs) {
    const signals = d.signals ? Object.values(d.signals).filter((x) => x && x.detected).length : 0;
    extrasByKey.set(keyOf(d.projectId, d.domain), { extras: d.extras || {}, score: d.score ?? null, signals, signalScore: d.signalScore ?? null });
  }
  for (const row of book.rows) {
    const key = keyOf(row.projectId, row.domain);
    const ex = extrasByKey.get(key)?.extras || {};
    const bm = pick(ex, [/business.?model/i, /^model$/i, /b2b|b2c/i, /^type$/i, /customer.?type/i]);
    const mauRaw = pick(ex, [/^mau$/i, /monthly.?active/i, /\bmau\b/i, /active.?users/i, /website.?traffic/i, /monthly.?(website.?)?visits/i]);
    const industry = row.industry || pick(ex, [/category/i, /segment/i, /domain.?type/i, /^type$/i], /sub/i);
    const facts: AccountFacts = {
      industry,
      location: row.location,
      country: row.country,
      employees: row.employeeCount > 0 ? (employeesOf(row.employees) ?? row.employeeCount) : employeesOf(row.employees),
      revenue: parseAmount(row.revenue, true),
      mau: parseAmount(mauRaw, false),
      tech: row.tech,
      businessModel: normalizeBusinessModel(bm),
    };
    const meta = extrasByKey.get(key);
    const state = pick(ex, [/^state$/i, /province/i, /^region$/i]);
    const city = pick(ex, [/^city$/i, /^hq.?city$/i]);
    out.set(key, {
      key, row: industry === row.industry ? row : { ...row, industry }, facts, raw: ex,
      territory: territoryOf(state, city, row.country, row.location),
      signals: meta?.signals || 0,
      signalScore: meta?.signalScore ?? null,
      category: pick(ex, [/category/i, /segment/i], /sub/i),
      funding: pick(ex, [/funding.?stage/i, /^funding/i, /series/i, /^stage$/i]),
      hq: [city, state].filter(Boolean).join(", ") || row.location,
      extra: {
        founded: pick(ex, [/founded/i, /year.?established/i, /inception/i]),
        linkedin: pick(ex, [/company.?linkedin/i, /linkedin/i], /contact|person|lead/i),
        website: pick(ex, [/^website$/i, /web.?site/i, /^url$/i]) || row.domain,
        description: pick(ex, [/description/i, /about/i, /overview/i, /summary/i]),
        aiScore: extrasByKey.get(key)?.score ?? null,
        aiReason: String(ex.scoreReason || ""),
        aiAt: String(ex.scoredAt || ""),
      },
    });
  }
  return out;
}

const INDIA_REGIONS: Array<[string, RegExp]> = [
  ["India North", /delhi|haryana|gurgaon|gurugram|noida|punjab|chandigarh|uttar pradesh|lucknow|uttarakhand|dehradun|himachal|jammu|kashmir|rajasthan|jaipur/i],
  ["India South", /karnataka|bangalore|bengaluru|tamil|chennai|kerala|kochi|andhra|telangana|hyderabad|puducherry|pondicherry|coimbatore|mysore/i],
  ["India West", /maharashtra|mumbai|pune|gujarat|ahmedabad|surat|goa|nagpur/i],
  ["India East", /bengal|kolkata|odisha|bhubaneswar|bihar|patna|jharkhand|assam|guwahati|meghalaya|tripura|manipur|nagaland|mizoram|sikkim|arunachal/i],
  ["India Central", /madhya pradesh|indore|bhopal|chhattisgarh|raipur/i],
];

export function territoryOf(state: string, city: string, country: string, location: string): string {
  const hay = `${state} ${city} ${location}`;
  const isIndia = /india/i.test(country) || /india/i.test(location) || INDIA_REGIONS.some(([, re]) => re.test(hay));
  if (isIndia) {
    const hit = INDIA_REGIONS.find(([, re]) => re.test(hay));
    return hit ? hit[0] : "India";
  }
  return country || location || "";
}

export function outreachOf(stage: string): "Active" | "Paused" | "Not Started" | "Meeting Booked" {
  if (stage === "Meeting Booked") return "Meeting Booked";
  if (stage === "In Sequence" || stage === "Engaged") return "Active";
  if (stage === "In Campaign") return "Paused";
  return "Not Started";
}

export const TAL_CHANGE_LIMIT = 1000;

export async function monthlyChanges(me: SdrIdentity): Promise<number> {
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const rows = await DataBuildingActivity.aggregate<{ n: number }>([
    { $match: { companyId: me.companyId, count: { $gt: 0 }, createdAt: { $gte: start } } },
    { $group: { _id: null, n: { $sum: "$count" } } },
  ]);
  return rows[0]?.n || 0;
}

export type TalScope = { me: SdrIdentity; base: SdrIdentity; assignedElsewhere: Set<string>; assignedAway: Set<string> };

export async function talScope(base: SdrIdentity): Promise<TalScope> {
  await connectDB();
  if (base.head) return { me: base, base, assignedElsewhere: new Set(), assignedAway: new Set() };
  const [mine, away] = await Promise.all([
    TalAccount.find({ companyId: base.companyId, ownerEmail: base.email, projectId: { $nin: base.projectIds } }).select("projectId domain").lean<Array<{ projectId: string; domain: string }>>(),
    TalAccount.find({ companyId: base.companyId, projectId: { $in: base.projectIds }, ownerEmail: { $nin: ["", base.email] } }).select("projectId domain").lean<Array<{ projectId: string; domain: string }>>(),
  ]);
  const extra = Array.from(new Set(mine.map((m) => m.projectId)));
  const me = extra.length ? { ...base, projectIds: [...base.projectIds, ...extra] } : base;
  return { me, base, assignedElsewhere: new Set(mine.map((m) => keyOf(m.projectId, m.domain))), assignedAway: new Set(away.map((a) => keyOf(a.projectId, a.domain))) };
}

export function inScope(scope: TalScope, projectId: string, domain: string): boolean {
  const k = keyOf(projectId, domain);
  if (scope.assignedAway.has(k)) return false;
  return scope.base.projectIds.includes(projectId) || scope.assignedElsewhere.has(k);
}

export function toProfileDto(d: ProfileDoc, active = 0): IcpProfileDto {
  return {
    id: d.id,
    name: d.name,
    description: d.description || "",
    industries: d.industries || [],
    ...splitLocations(d),
    staffLocations: d.staffLocations || [],
    excludeStaffLocations: d.excludeStaffLocations || [],
    staffMinPct: staffMinPct(d.staffMinPct),
    sizeMin: d.sizeMin ?? null,
    sizeMax: d.sizeMax ?? null,
    revenueMin: d.revenueMin ?? null,
    revenueMax: d.revenueMax ?? null,
    technologies: d.technologies || [],
    businessModel: (d.businessModel || "") as IcpProfileDto["businessModel"],
    titles: d.titles || [],
    customerProfile: d.customerProfile || "",
    fundingStages: d.fundingStages || [],
    mauMin: d.mauMin ?? null,
    mauMax: d.mauMax ?? null,
    storesMin: d.storesMin ?? null,
    storesMax: d.storesMax ?? null,
    categories: d.categories || [],
    rules: (d.rules || []).map((r) => ({
      id: r.id, attribute: r.attribute, condition: r.condition, values: r.values || [], min: r.min ?? null, max: r.max ?? null,
      priority: r.priority, missing: r.missing,
    })),
    status: d.status || "active",
    createdBy: d.createdBy || "",
    createdByName: d.createdByName || "",
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
    updatedAt: d.updatedAt ? new Date(d.updatedAt).toISOString() : null,
    generatedAt: d.generatedAt ? new Date(d.generatedAt).toISOString() : null,
    counts: {
      analysed: d.counts?.analysed || 0,
      relevant: d.counts?.relevant || 0,
      review: d.counts?.review || 0,
      notRelevant: d.counts?.notRelevant || 0,
      active,
    },
  };
}

export async function logActivity(me: SdrIdentity, kind: string, title: string, detail = "", count = 0) {
  await DataBuildingActivity.create({
    companyId: me.companyId, projectIds: me.projectIds, kind, title, detail, count, actor: me.email, actorName: me.name,
  }).catch(() => null);
}

export async function generateForProfile(me: SdrIdentity, profile: ProfileDoc, opts: { fresh?: boolean; universe?: Map<string, UniverseEntry> } = {}) {
  await connectDB();
  const universe = opts.universe || await loadUniverse(me, opts.fresh ?? true);
  const rules = (profile.rules || []) as IcpRule[];
  const existing = await TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds } })
    .select("projectId domain profileId score state")
    .lean<Array<{ projectId: string; domain: string; profileId?: string; score?: number; state?: TalState }>>();
  const byKey = new Map(existing.map((e) => [keyOf(e.projectId, e.domain), e]));
  const counts = { analysed: 0, relevant: 0, review: 0, notRelevant: 0 };
  const ops: Array<Record<string, unknown>> = [];
  const now = new Date();
  for (const u of universe.values()) {
    const fit = scoreAccount(rules, u.facts);
    counts.analysed += 1;
    if (fit.status === "relevant") counts.relevant += 1;
    else if (fit.status === "review") counts.review += 1;
    else counts.notRelevant += 1;
    const prev = byKey.get(u.key);
    const sameProfile = prev?.profileId === profile.id;
    if (prev && !sameProfile && (prev.score || 0) > fit.score) continue;
    const set: Record<string, unknown> = {
      name: u.row.name, profileId: profile.id, score: fit.score, confidence: fit.confidence, status: fit.status,
      outcomes: fit.outcomes, missing: fit.missing, scoredAt: now,
    };
    if (!prev || prev.state === "candidate") set.priority = priorityFor(fit.score);
    ops.push({
      updateOne: {
        filter: { companyId: me.companyId, projectId: u.row.projectId, domain: normalizeDomain(u.row.domain) },
        update: { $set: set, $setOnInsert: { state: "candidate", source: "icp" } },
        upsert: true,
      },
    });
  }
  for (let i = 0; i < ops.length; i += 500) {
    await TalAccount.bulkWrite(ops.slice(i, i + 500) as Parameters<typeof TalAccount.bulkWrite>[0], { ordered: false });
  }
  await IcpProfile.updateOne({ id: profile.id }, { $set: { generatedAt: now, counts } });
  return counts;
}

export async function rescoreActiveProfiles(me: SdrIdentity) {
  await connectDB();
  const profiles = await IcpProfile.find({ companyId: me.companyId, status: "active" }).lean<ProfileDoc[]>();
  if (profiles.length === 0) return 0;
  const universe = await loadUniverse(me, true);
  for (const p of profiles) await generateForProfile(me, p, { universe });
  return profiles.length;
}

export async function scoreOne(me: SdrIdentity, profileId: string, projectId: string, domain: string) {
  const profile = profileId ? await IcpProfile.findOne({ id: profileId, companyId: me.companyId }).lean<ProfileDoc | null>() : null;
  const universe = await loadUniverse(me);
  const u = universe.get(keyOf(projectId, domain));
  if (!u) return null;
  const fit = profile ? scoreAccount((profile.rules || []) as IcpRule[], u.facts) : null;
  return { u, fit, profile };
}
