import { connectDB } from "@/lib/mongodb";
import ProjectAccount from "@/lib/models/project-account";
import IcpProfile from "@/lib/models/icp-profile";
import TalAccount from "@/lib/models/tal-account";
import DataBuildingActivity from "@/lib/models/data-building-activity";
import { normalizeDomain } from "@/lib/accounts-domain";
import { loadAccountBook, type SdrAccountRow } from "@/lib/enterprise/sdr-book";
import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import {
  normalizeBusinessModel, parseAmount, priorityFor, scoreAccount,
  type AccountFacts, type FitResult, type IcpProfileDto, type IcpRule, type TalState,
} from "@/lib/enterprise/data-building-rules";

export type UniverseEntry = {
  key: string;
  row: SdrAccountRow;
  facts: AccountFacts;
  extra: { founded: string; linkedin: string; website: string; description: string; aiScore: number | null; aiReason: string; aiAt: string };
  raw: Record<string, unknown>;
};

export type ProfileDoc = {
  id: string; companyId: string; name: string; description?: string; industries?: string[]; locations?: string[];
  sizeMin?: number | null; sizeMax?: number | null; revenueMin?: number | null; revenueMax?: number | null;
  technologies?: string[]; businessModel?: string; rules?: IcpRule[]; status?: "active" | "paused";
  createdBy?: string; createdByName?: string; createdAt?: Date; updatedAt?: Date; generatedAt?: Date | null;
  counts?: { analysed?: number; relevant?: number; review?: number; notRelevant?: number };
};

export type TalDoc = {
  companyId: string; projectId: string; domain: string; name?: string; profileId?: string; score?: number;
  confidence?: "High" | "Medium" | "Low"; status?: "relevant" | "review" | "not_relevant"; outcomes?: FitResult["outcomes"];
  missing?: string[]; state?: TalState; priority?: "high" | "medium" | "low"; source?: string;
  addedToTalAt?: Date | null; addedToTalBy?: string; stateNote?: string; scoredAt?: Date | null; createdAt?: Date; updatedAt?: Date;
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

export async function loadUniverse(me: SdrIdentity, fresh = false): Promise<Map<string, UniverseEntry>> {
  const out = new Map<string, UniverseEntry>();
  if (me.projectIds.length === 0) return out;
  await connectDB();
  const [book, docs] = await Promise.all([
    loadAccountBook(me, fresh),
    ProjectAccount.find({ projectId: { $in: me.projectIds }, dnc: { $ne: true }, junk: { $ne: true } })
      .select("projectId domain extras score")
      .lean<Array<{ projectId: string; domain: string; extras?: Record<string, unknown>; score?: number | null }>>(),
  ]);
  const extrasByKey = new Map<string, { extras: Record<string, unknown>; score: number | null }>();
  for (const d of docs) extrasByKey.set(keyOf(d.projectId, d.domain), { extras: d.extras || {}, score: d.score ?? null });
  for (const row of book.rows) {
    const key = keyOf(row.projectId, row.domain);
    const ex = extrasByKey.get(key)?.extras || {};
    const bm = pick(ex, [/business.?model/i, /^model$/i, /b2b|b2c/i, /^type$/i, /customer.?type/i]);
    const mauRaw = pick(ex, [/^mau$/i, /monthly.?active/i, /\bmau\b/i, /active.?users/i]);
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
    out.set(key, {
      key, row: industry === row.industry ? row : { ...row, industry }, facts, raw: ex,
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

export function toProfileDto(d: ProfileDoc, active = 0): IcpProfileDto {
  return {
    id: d.id,
    name: d.name,
    description: d.description || "",
    industries: d.industries || [],
    locations: d.locations || [],
    sizeMin: d.sizeMin ?? null,
    sizeMax: d.sizeMax ?? null,
    revenueMin: d.revenueMin ?? null,
    revenueMax: d.revenueMax ?? null,
    technologies: d.technologies || [],
    businessModel: (d.businessModel || "") as IcpProfileDto["businessModel"],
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

export async function logActivity(me: SdrIdentity, kind: string, title: string, detail = "") {
  await DataBuildingActivity.create({
    companyId: me.companyId, projectIds: me.projectIds, kind, title, detail, actor: me.email, actorName: me.name,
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
