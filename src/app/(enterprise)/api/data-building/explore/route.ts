import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { normalizeDomain } from "@/lib/accounts-domain";
import { sdrIdentity, type SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { inScope, talScope } from "@/lib/enterprise/data-building";
import { loadLeadBook } from "@/lib/enterprise/sdr-book";
import { freeGate } from "@/lib/enterprise/free-plan";
import { criteriaFrom, type HarvestCriteria, type IcpLike } from "@/lib/search/harvest-criteria";
import { searchMongo, type HarvestHit } from "@/lib/search/harvest-mongo";
import { searchSolr, solrConfigured } from "@/lib/search/solr";
import { isFreePlan } from "@/lib/enterprise/free-plan";
import { PREVIEW_COMPANIES } from "@/lib/enterprise/pricing";
import { companyCards, companyDetail, companyDetailByDomain, type CompanyCard } from "@/lib/enterprise/company-people";
import { BuildAccount, BuildContext, BuildLead, BuildRun, ClientCompanyProfile } from "@/lib/models/build-run";
import { cleanPersonName } from "@/lib/enterprise/normalize";
import { fillRevealed } from "@/lib/enterprise/revealed-fill";
import { photoOf, photosFor } from "@/lib/enterprise/photos";
import { fitScore, rankTerms, type FitContext, type FitIcp } from "@/lib/enterprise/fit-score";
import { RevealRecord } from "@/lib/models/reveal-credits";
import CompanyRating, { RATINGS, type Rating } from "@/lib/models/company-rating";
import { contactKeyOf } from "@/lib/enterprise/reveal-rules";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const PER = 50;
const NO_DB = "The company database isn't connected.";

async function who(actor: string) {
  const m = await sdrIdentity(actor, { allowHead: true }).catch(() => null);
  return m && m.companyId ? m : null;
}

type Scope = "all" | "new" | "saved";
const CHUNK = 8000;

const wideCache = new Map<string, { at: number; p: ReturnType<typeof runNow> }>();
function run(c: HarvestCriteria, offset: number, limit: number): ReturnType<typeof runNow> {
  if (c.industries.length || c.nameQuery || c.onlyDomains || offset > 500) return runNow(c, offset, limit);
  const key = JSON.stringify([c, offset, limit]);
  const hit = wideCache.get(key);
  if (hit && Date.now() - hit.at < 900_000) return hit.p;
  const p = runNow(c, offset, limit);
  wideCache.set(key, { at: Date.now(), p });
  p.catch(() => wideCache.delete(key));
  if (wideCache.size > 200) wideCache.delete(wideCache.keys().next().value as string);
  return p;
}

async function runNow(c: HarvestCriteria, offset: number, limit: number) {
  const mongo = () => searchMongo(c, offset, Math.max(1, limit)).then((o) => (limit > 0 ? o : { ...o, hits: [] }));
  return solrConfigured() ? searchSolr(c, offset, limit).catch(mongo) : mongo();
}

const savedBusy = new Set<string>();
const savedCache = new Map<string, { at: number; p: Promise<string[]> }>();
function savedDomains(companyId: string, listId: string): Promise<string[]> {
  const key = `${companyId}:${listId}`;
  const hit = savedCache.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && (age < 120_000 || (savedBusy.has(key) && age < 1_800_000))) return hit.p;
  savedBusy.add(key);
  const p = (async () => {
    await connectDB();
    const drafts = listId ? [] : await BuildRun.distinct("id", { companyId, status: "draft" });
    const rows = await BuildAccount.distinct("domain", { companyId, excluded: { $in: ["", null] }, ...(listId ? { runId: listId } : drafts.length ? { runId: { $nin: drafts } } : {}) });
    return rows.map((d) => String(d || "")).filter(Boolean);
  })();
  void p.then(() => savedCache.set(key, { at: Date.now(), p })).catch(() => { if (savedCache.get(key)?.p === p) savedCache.delete(key); }).finally(() => savedBusy.delete(key));
  if (hit && age < 1_800_000) return hit.p;
  savedCache.set(key, { at: Date.now(), p });
  if (savedCache.size > 200) savedCache.delete(savedCache.keys().next().value as string);
  return p;
}

const chunks = (list: string[]) => { const out: string[][] = []; for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK)); return out; };

const countCache = new Map<string, { at: number; n: number }>();
async function savedCount(key: string, c: HarvestCriteria, saved: string[]): Promise<number> {
  const hit = countCache.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && age < 120_000) return hit.n;
  if (!saved.length) return 0;
  if (hit && age < 1_800_000) {
    countCache.set(key, { at: Date.now(), n: hit.n });
    void countSaved(key, c, saved);
    return hit.n;
  }
  return countSaved(key, c, saved);
}

async function countSaved(key: string, c: HarvestCriteria, saved: string[]): Promise<number> {
  const parts = await Promise.all(chunks(saved).map((d) => run({ ...c, onlyDomains: d }, 0, 0).then((o) => o.total ?? o.atLeast ?? 0).catch(() => 0)));
  const n = parts.reduce((a, b) => a + b, 0);
  countCache.set(key, { at: Date.now(), n });
  if (countCache.size > 500) countCache.delete(countCache.keys().next().value as string);
  return n;
}

const CTX_KEYS = ["overview", "products", "won", "lost", "clients", "leadTargets", "pitch", "sellsTo"] as const;
const ctxCache = new Map<string, { at: number; ctx: FitContext }>();
async function contextFor(companyId: string, profileId: string): Promise<FitContext> {
  const key = `${companyId}:${profileId}`;
  const hit = ctxCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.ctx;
  await connectDB();
  const doc = profileId && profileId !== "own"
    ? await ClientCompanyProfile.findOne({ id: profileId, companyId }).lean<Record<string, unknown> | null>()
    : await BuildContext.findOne({ companyId }).lean<Record<string, unknown> | null>();
  const ctx = Object.fromEntries(CTX_KEYS.map((k) => [k, String(doc?.[k] || "")])) as FitContext;
  ctxCache.set(key, { at: Date.now(), ctx });
  return ctx;
}

type ScoreHit = Pick<HarvestHit, "domain" | "employees" | "size" | "industry" | "country" | "foundedYear" | "type">;

function fitIcpOf(icp: IcpLike & { customerProfile?: string }): FitIcp {
  return {
    industries: icp.industries || [], locations: icp.locations || [], excludeLocations: icp.excludeLocations || [], sizeMin: icp.sizeMin ?? null, sizeMax: icp.sizeMax ?? null,
    customerProfile: icp.customerProfile || [(icp.industries || []).length ? `Companies in ${(icp.industries || []).join(", ")}` : "", (icp.locations || []).length ? `based in ${(icp.locations || []).join(", ")}` : ""].filter(Boolean).join(" "),
  };
}

type Scored = { score: number; reason: string; confidence: string };

function scoreHits(icp: IcpLike & { customerProfile?: string }, ctx: FitContext, hits: ScoreHit[], cards: Map<string, CompanyCard>) {
  const fit = fitIcpOf(icp);
  const out: Record<string, { score: number; reason: string; confidence: string }> = {};
  for (const h of hits) {
    const c = cards.get(h.domain);
    const f = fitScore(fit, ctx, {
      enriched: {
        industry: c?.industry || h.industry || "", employee_count: h.employees != null ? String(h.employees) : c?.size || h.size || "",
        description: c?.about || "", specialties: (c?.specialties || []).join(", "), category: (c?.categories || []).join(", "),
        founded_year: c?.foundedYear ? String(c.foundedYear) : h.foundedYear ? String(h.foundedYear) : "", company_type: c?.type || h.type || "",
        linkedin_followers: c?.followers != null ? String(c.followers) : "", country: c?.hq.country || h.country || "",
      },
      hqCountry: h.country || "",
    });
    out[h.domain] = { score: f.score, reason: f.reason.replace("little is known about this company yet", "scored against your company profile"), confidence: f.confidence };
  }
  return out;
}

const POOL = 1000;
const BY_SIZE = 200;

async function cardsFor(domains: string[]): Promise<Map<string, CompanyCard>> {
  const groups: string[][] = [];
  for (let i = 0; i < domains.length; i += 80) groups.push(domains.slice(i, i + 80));
  const out = new Map<string, CompanyCard>();
  const worker = async () => {
    for (let g = groups.pop(); g; g = groups.pop()) {
      const part = g;
      const m = await companyCards(part, 12_000).catch(() => companyCards(part, 20_000));
      for (const [k, v] of m) out.set(k, v);
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  return out;
}

async function candidates(c: HarvestCriteria, terms: string[], total: number, size: number): Promise<HarvestHit[]> {
  if (total <= size || !terms.length) return (await run(c, 0, size)).hits;
  const bySize = Math.ceil(size * (BY_SIZE / POOL));
  const [text, big] = await Promise.all([run({ ...c, terms }, 0, size - bySize), run(c, 0, bySize)]);
  return [...text.hits, ...big.hits];
}

type Ranked = Array<{ hit: HarvestHit; fit: Scored }>;
const poolCache = new Map<string, { at: number; p: Promise<Ranked> }>();

function rankedPool(key: string, c: HarvestCriteria, icp: IcpLike & { customerProfile?: string }, ctx: FitContext, scope: Scope, saved: string[], total: number): Promise<Ranked> {
  const hit = poolCache.get(key);
  if (hit && Date.now() - hit.at < 900_000) return hit.p;
  const p = (async () => {
    const terms = rankTerms(fitIcpOf(icp), ctx);
    let found: HarvestHit[] = [];
    if (scope === "saved") {
      const parts = chunks(saved);
      const each = total <= POOL ? POOL : Math.ceil(POOL / Math.max(1, parts.length));
      found = (await Promise.all(parts.map((d) => candidates({ ...c, onlyDomains: d }, terms, d.length, each)))).flat();
    } else {
      const all = await candidates(c, terms, total, POOL);
      const have = scope === "new" ? new Set(saved) : null;
      found = have ? all.filter((h) => !have.has(h.domain)) : all;
    }
    const seen = new Set<string>();
    const hits = found.filter((h) => h.domain && !seen.has(h.domain) && !!seen.add(h.domain));
    const scores = scoreHits(icp, ctx, hits, await cardsFor(hits.map((h) => h.domain)));
    return hits.map((h) => ({ hit: h, fit: scores[h.domain] })).sort((a, b) => b.fit.score - a.fit.score || (b.hit.employees ?? -1) - (a.hit.employees ?? -1));
  })();
  poolCache.set(key, { at: Date.now(), p });
  p.catch(() => poolCache.delete(key));
  if (poolCache.size > 60) poolCache.delete(poolCache.keys().next().value as string);
  return p;
}

async function ratingsFor(companyId: string, domains: string[]): Promise<Record<string, Rating>> {
  const list = Array.from(new Set(domains.filter(Boolean)));
  if (!list.length) return {};
  await connectDB();
  const rows = await CompanyRating.find({ companyId, domain: { $in: list } }).select("domain rating").lean<Array<{ domain: string; rating: Rating }>>();
  return Object.fromEntries(rows.map((r) => [r.domain, r.rating]));
}

type LeadRow = { projectId: string; key: string; accountDomain: string; input?: Record<string, string>; enriched?: Record<string, string> };

async function workspacePeople(base: SdrIdentity, domain: string) {
  await connectDB();
  const scope = await talScope(base);
  const m = scope.me;
  const mine = (projectId: string) => !!m.head || inScope(scope, projectId, domain);
  const [gate, book, listed, active] = await Promise.all([
    freeGate(m.companyId),
    loadLeadBook(m, false, true),
    BuildLead.find({ projectId: { $in: m.projectIds }, accountDomain: domain, companyId: m.companyId }).sort({ updatedAt: -1 }).limit(300).select("projectId key accountDomain input enriched").lean<LeadRow[]>(),
    BuildRun.find({ companyId: m.companyId, projectId: { $in: m.projectIds }, status: { $in: ["queued", "running"] }, name: /^People at / }).select("id name").limit(50).lean<Array<{ id: string; name: string }>>(),
  ]);
  const open = !gate || gate.domains.has(domain);
  const saved: LeadRow[] = book.rows.filter((l) => normalizeDomain(l.accountDomain) === domain)
    .map((l) => ({ projectId: l.projectId, key: l.id, accountDomain: domain, input: { full_name: l.name, job_title: l.title, linkedin_url: l.linkedin, email: l.email, phone: l.phone } }));
  const rows = await fillRevealed(m.companyId, open ? [...saved, ...listed].filter((l) => mine(l.projectId)) : listed.filter((l) => mine(l.projectId)));
  const val = (l: LeadRow, k: string) => String(l.input?.[k] || l.enriched?.[k] || "").trim();
  const photos = await photosFor(rows.map((l) => val(l, "linkedin_url")));
  const seen = new Set<string>();
  const people = [];
  for (const l of rows) {
    const name = cleanPersonName(val(l, "full_name") || `${val(l, "first_name")} ${val(l, "last_name")}`.trim());
    const linkedin = val(l, "linkedin_url");
    if (!name) continue;
    const ids = [`n:${name.toLowerCase()}`, linkedin ? `l:${linkedin.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "")}` : ""].filter(Boolean);
    const dup = ids.some((k) => seen.has(k));
    ids.forEach((k) => seen.add(k));
    if (dup) continue;
    people.push({ projectId: l.projectId, name, title: val(l, "job_title"), linkedin, email: val(l, "email"), phone: val(l, "phone"), photo: String(l.enriched?.photo_url || "") || photoOf(photos, linkedin) });
  }
  const hit = active.length ? await BuildAccount.findOne({ runId: { $in: active.map((r) => r.id) }, domain }).select("runId").lean<{ runId: string } | null>() : null;
  const run = hit ? active.find((r) => r.id === hit.runId) : null;
  return { people, running: run ? { id: run.id, name: run.name } : null };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const m = await who(sp.get("actor") || "");
  if (!m) return bad("Unauthorized", 403);
  const view = sp.get("view") || "";

  if (view === "company") {
    if (!harvestDbConfigured()) return bad(NO_DB, 503);
    const id = sp.get("id") || "";
    const domain = normalizeDomain(sp.get("domain") || "");
    const company = id ? await companyDetail(id) : await companyDetailByDomain(domain);
    if (!company) return bad("We don't have this company in the Harvin database yet.", 404);
    const ratings = await ratingsFor(m.companyId, [company.domain]);
    return NextResponse.json({ company, rating: ratings[company.domain] || null });
  }

  if (view === "ratings") {
    const domains = (sp.get("d") || "").split(",").map((d) => normalizeDomain(d)).filter(Boolean).slice(0, 200);
    return NextResponse.json({ ratings: await ratingsFor(m.companyId, domains) });
  }

  if (view === "people") {
    const domain = normalizeDomain(sp.get("domain") || "");
    if (!domain || !m.projectIds.length) return NextResponse.json({ people: [], running: null });
    return NextResponse.json(await workspacePeople(m, domain));
  }

  if (view === "person") {
    await connectDB();
    const input = { name: sp.get("name") || "", linkedin: sp.get("linkedin") || "", domain: sp.get("domain") || "" };
    const key = contactKeyOf(input);
    const email = (sp.get("email") || "").trim().toLowerCase();
    const or: Array<Record<string, unknown>> = [];
    if (key) or.push({ contactKey: key });
    if (input.linkedin) or.push({ linkedin: input.linkedin });
    if (email) or.push({ value: email });
    if (!or.length) return NextResponse.json({ reveals: [] });
    const rows = await RevealRecord.find({ companyId: m.companyId, $or: or }).sort({ createdAt: -1 }).limit(20)
      .select("kind status value actor source createdAt").lean<Array<{ kind: string; status: string; value?: string; actor?: string; source?: string; createdAt?: Date }>>();
    return NextResponse.json({
      reveals: rows.map((r) => ({ kind: r.kind, status: r.status, value: r.status === "revealed" ? r.value || "" : "", by: r.actor || "", source: r.source || "", at: r.createdAt ? r.createdAt.toISOString() : null })),
    });
  }

  return bad("Unknown view");
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const m = await who(String(body.actor || ""));
  if (!m) return bad("Unauthorized", 403);
  const action = String(body.action || "");

  if (action === "search") {
    if (!harvestDbConfigured()) return bad(NO_DB, 503);
    const icp = (body.icp && typeof body.icp === "object" ? body.icp : {}) as IcpLike;
    const criteria = criteriaFrom({ ...icp, criteria: Array.from(new Set([...(icp.criteria || []), "size", "geography", "workforce"])) });
    const nameQuery = String(body.q || "").trim().slice(0, 80);
    if (nameQuery.length >= 2) criteria.nameQuery = nameQuery;
    criteria.excludeJunk = true;
    const free = await isFreePlan(m.companyId);
    const scope: Scope = body.scope === "new" || body.scope === "saved" ? body.scope : "all";
    const listId = String(body.listId || "").slice(0, 80);
    const offset = Math.max(0, Math.min(100_000, Math.round(Number(body.offset) || 0)));
    const limit = free ? PREVIEW_COMPANIES : null;
    if (limit !== null && offset >= limit) return NextResponse.json({ total: 0, approx: false, hits: [], ratings: {}, limit, next: offset });
    const per = Math.max(1, Math.min(PER, Math.round(Number(body.per) || PER), limit === null ? PER : limit - offset));
    const ckey = `${m.companyId}:${listId}:${JSON.stringify(criteria)}`;
    try {
      const [saved, all, ctx] = await Promise.all([savedDomains(m.companyId, listId), run(criteria, 0, 0), contextFor(m.companyId, String(body.profileId || "own"))]);
      const allTotal = all.total ?? all.atLeast ?? 0;
      const savedN = await savedCount(ckey, criteria, saved);
      const counts = { all: allTotal, saved: savedN, new: Math.max(0, allTotal - savedN) };
      const target = icp as IcpLike & { customerProfile?: string };
      const poolKey = `${ckey}:${scope}:${saved.length}:${JSON.stringify([fitIcpOf(target), ctx])}`;
      const pool = await rankedPool(poolKey, criteria, target, ctx, scope, saved, counts[scope]);
      const rows = pool.slice(offset, offset + per);
      const hits = rows.map((r) => r.hit);
      const next = offset + hits.length;
      const cards = await companyCards(hits.map((h) => h.domain)).catch(() => new Map<string, CompanyCard>());
      return NextResponse.json({
        total: counts[scope], approx: scope === "all" && all.total == null, counts, hits, next, limit, per: PER,
        ratings: await ratingsFor(m.companyId, hits.map((h) => h.domain)),
        scores: Object.fromEntries(rows.map((r) => [r.hit.domain, r.fit])),
        ranked: pool.length,
        cards: Object.fromEntries(cards),
      });
    } catch (e) {
      console.error("[explore search]", e instanceof Error ? e.message : e);
      return bad("Couldn't load companies right now.", 502);
    }
  }

  if (action === "score") {
    const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : []).map((d) => normalizeDomain(String(d || ""))).filter(Boolean))).slice(0, 100);
    if (!domains.length) return NextResponse.json({ scores: {}, cards: {} });
    if (!harvestDbConfigured()) return bad(NO_DB, 503);
    const icp = (body.icp && typeof body.icp === "object" ? body.icp : {}) as IcpLike & { customerProfile?: string };
    try {
      const [cards, ctx] = await Promise.all([companyCards(domains), contextFor(m.companyId, String(body.profileId || "own"))]);
      const known = Array.from(cards.values()).map((c) => ({ domain: c.domain, employees: c.employees, size: c.size, industry: c.industry, country: c.hq.country, foundedYear: c.foundedYear, type: c.type }));
      return NextResponse.json({ scores: scoreHits(icp, ctx, known, cards), cards: Object.fromEntries(cards) });
    } catch (e) {
      console.error("[explore score]", e instanceof Error ? e.message : e);
      return bad("Couldn't score these companies right now.", 502);
    }
  }

  if (action === "rate") {
    const domain = normalizeDomain(String(body.domain || ""));
    if (!domain) return bad("Pick a company first.");
    await connectDB();
    const rating = String(body.rating || "");
    if (!rating) {
      await CompanyRating.deleteOne({ companyId: m.companyId, domain });
      return NextResponse.json({ ok: true, rating: null });
    }
    if (!(RATINGS as readonly string[]).includes(rating)) return bad("Unknown score.");
    await CompanyRating.updateOne({ companyId: m.companyId, domain }, { $set: { rating, name: String(body.name || "").slice(0, 200), by: m.email } }, { upsert: true });
    return NextResponse.json({ ok: true, rating });
  }

  return bad("Unknown action");
}
