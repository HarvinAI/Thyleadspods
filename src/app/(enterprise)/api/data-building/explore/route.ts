import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { normalizeDomain } from "@/lib/accounts-domain";
import { sdrIdentity, type SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { inScope, talScope } from "@/lib/enterprise/data-building";
import { openListIds } from "@/lib/enterprise/list-scope";
import { loadLeadBook } from "@/lib/enterprise/sdr-book";
import { freeGate } from "@/lib/enterprise/free-plan";
import { criteriaFrom, type HarvestCriteria, type IcpLike } from "@/lib/search/harvest-criteria";
import { searchMongo, type HarvestHit } from "@/lib/search/harvest-mongo";
import { searchSolr, solrConfigured, solrKnownDomains, solrMatchingDomains } from "@/lib/search/solr";
import { isFreePlan } from "@/lib/enterprise/free-plan";
import { PREVIEW_COMPANIES } from "@/lib/enterprise/pricing";
import { companyCards, companyDetail, companyDetailByDomain, followersById, publicTags, type CompanyCard } from "@/lib/enterprise/company-people";
import { BuildAccount, BuildContext, BuildLead, BuildRun, ClientCompanyProfile } from "@/lib/models/build-run";
import { cleanPersonName } from "@/lib/enterprise/normalize";
import { fillRevealed } from "@/lib/enterprise/revealed-fill";
import { photoOf, photosFor } from "@/lib/enterprise/photos";
import { ENRICH_MENU_KEYS } from "@/lib/enterprise/build-fields";
import { hashOf, sharedResult } from "@/lib/enterprise/shared-result";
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
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

async function run(c: HarvestCriteria, offset: number, limit: number) {
  const mongo = () => searchMongo(c, offset, Math.max(1, limit)).then((o) => (limit > 0 ? o : { ...o, hits: [] }));
  return solrConfigured() ? searchSolr(c, offset, limit).catch(mongo) : mongo();
}

type MyLists = string[] | null;

const inProjects = (lists: MyLists) => (lists ? { projectId: { $in: lists } } : {});
const runsOf = (listId: string) => ({ $in: listId.split(",") });

async function listVersion(companyId: string, listId: string, lists: MyLists): Promise<string> {
  await connectDB();
  const [runs, size] = await Promise.all([
    BuildRun.find({ companyId, ...(listId ? { id: runsOf(listId) } : inProjects(lists)) }).select("status companiesAt").lean<Array<{ status: string; companiesAt?: Date | null }>>(),
    listId ? BuildAccount.countDocuments({ runId: runsOf(listId), excluded: { $in: ["", null] } }) : 0,
  ]);
  return [runs.length, runs.filter((r) => r.status === "draft").length, size, Math.max(0, ...runs.map((r) => (r.companiesAt ? new Date(r.companiesAt).getTime() : 0)))].join(".");
}

type ListAccount = { domain: string; name?: string; input?: Record<string, string>; enriched?: Record<string, string>; estimated?: Record<string, string> };

const listRuns = async (companyId: string, listId: string, lists: MyLists) => (listId ? runsOf(listId) : { $in: await BuildRun.distinct("id", { companyId, status: { $ne: "draft" }, ...inProjects(lists || []) }) });

async function notInDatabase(companyId: string, listId: string, lists: MyLists, c: HarvestCriteria, saved: string[]): Promise<string[]> {
  const plain = { ...c, nameQuery: undefined, excludeJunk: undefined };
  if (!(listId || lists) || !solrConfigured() || !saved.length || JSON.stringify(plain) !== JSON.stringify(criteriaFrom({}))) return [];
  const known = await Promise.all(chunks(saved).map(solrKnownDomains)).catch(() => null);
  if (!known) return [];
  const missing = saved.filter((d) => !known.some((k) => k.has(d)));
  const q = (c.nameQuery || "").trim();
  if (!q || !missing.length) return missing.sort();
  const like = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const rows = await BuildAccount.find({ runId: await listRuns(companyId, listId, lists), companyId, domain: { $in: missing }, excluded: { $in: ["", null] }, $or: [{ name: like }, { domain: like }] }).select("domain").lean<Array<{ domain: string }>>();
  return Array.from(new Set(rows.map((x) => x.domain))).sort();
}

async function ownRows(companyId: string, listId: string, lists: MyLists, domains: string[]): Promise<HarvestHit[]> {
  if (!domains.length) return [];
  const rows = await BuildAccount.find({ runId: await listRuns(companyId, listId, lists), companyId, domain: { $in: domains }, excluded: { $in: ["", null] } }).sort({ domain: 1 }).select("domain name input enriched estimated").lean<ListAccount[]>();
  return onePerSite(rows.map((a) => {
    const f = (k: string) => String(a.input?.[k] || a.enriched?.[k] || a.estimated?.[k] || "").trim();
    const employees = Number(f("employee_count").replace(/,/g, ""));
    return {
      id: "", name: a.name || f("company_name") || a.domain, domain: a.domain, linkedinUrl: f("company_linkedin_url"), industry: f("industry"), employees: employees > 0 ? employees : null,
      size: employees > 0 ? "" : f("employee_count"), revenue: "", country: f("country"), city: f("location").split(",")[0].trim() === f("country") ? "" : f("location").split(",")[0].trim(),
      foundedYear: Number(f("founded_year")) || null, type: f("company_type"), tech: [], keywords: [], parent: "", staffTop: "", categories: [], about: f("description"), specialties: [],
    } as HarvestHit;
  }));
}

function savedDomains(companyId: string, listId: string, lists: MyLists, version: string): Promise<string[]> {
  return sharedResult(`xsaved:${companyId}:${listId}:${listId || !lists ? "" : hashOf([lists])}:${version}`, 2 * MINUTE, DAY, async () => {
    await connectDB();
    if (!listId && lists) {
      const runs = await BuildRun.distinct("id", { companyId, status: { $ne: "draft" }, ...inProjects(lists) });
      return (await BuildAccount.distinct("domain", { companyId, runId: { $in: runs }, excluded: { $in: ["", null] } })).map((d) => String(d || "")).filter(Boolean);
    }
    const drafts = listId ? [] : await BuildRun.distinct("id", { companyId, status: "draft" });
    const rows = await BuildAccount.distinct("domain", { companyId, excluded: { $in: ["", null] }, ...(listId ? { runId: runsOf(listId) } : drafts.length ? { runId: { $nin: drafts } } : {}) });
    return rows.map((d) => String(d || "")).filter(Boolean);
  });
}

const chunks = (list: string[]) => { const out: string[][] = []; for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK)); return out; };

async function recordCount(c: HarvestCriteria): Promise<number | undefined> {
  if (!solrConfigured() || JSON.stringify(c) !== JSON.stringify({ ...criteriaFrom({}), excludeJunk: true })) return undefined;
  return sharedResult("xrecords", 60 * MINUTE, DAY, async () => {
    const o = await searchSolr({ ...criteriaFrom({}), keepDuplicates: true }, 0, 0);
    if (!o.total) throw new Error("No record count");
    return o.total;
  }).catch(() => undefined);
}

const ruleKey = (c: HarvestCriteria): unknown => ({ ...c, ...(c.staffIn?.length ? { staffRule: 2 } : {}), ...(c.countries.length || c.places?.length ? { hqRule: 2 } : {}) });

const COUNT_WAIT = 1500;
async function totalOf(c: HarvestCriteria): Promise<{ n: number; approx: boolean }> {
  const exact = sharedResult(`xtotal2:${hashOf(ruleKey(c))}`, 6 * 60 * MINUTE, 14 * DAY, async () => { const o = await (solrConfigured() ? searchSolr(c, 0, 0) : run(c, 0, 0)); return { n: o.total ?? o.atLeast ?? 0, approx: o.total == null }; });
  if (!solrConfigured()) return exact;
  const quick = new Promise<null>((r) => setTimeout(() => r(null), COUNT_WAIT));
  const got = await Promise.race([exact.catch(() => null), quick]);
  if (got) return got;
  const rough = await searchSolr({ ...c, keepDuplicates: true }, 0, 0).catch(() => null);
  return rough?.total != null ? { n: rough.total, approx: true } : exact;
}

async function savedCount(c: HarvestCriteria, saved: string[]): Promise<number> {
  const parts = await Promise.all(chunks(saved).map((d) => run({ ...c, onlyDomains: d }, 0, 0).then((o) => o.total ?? o.atLeast ?? 0)));
  return parts.reduce((a, b) => a + b, 0);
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
const SPARE = 1.2;

async function candidates(c: HarvestCriteria, terms: string[], total: number, size: number): Promise<HarvestHit[]> {
  if (total <= size || !terms.length) return (await run(c, 0, size)).hits;
  const wide = c.onlyDomains || c.nameQuery || !solrConfigured() ? c : { ...c, keepDuplicates: true };
  const bySize = Math.ceil(size * (BY_SIZE / POOL));
  const [text, big] = await Promise.all([run({ ...wide, terms }, 0, Math.ceil((size - bySize) * SPARE)), run(wide, 0, Math.ceil(bySize * SPARE))]);
  return [...text.hits, ...big.hits];
}

function onePerSite(found: HarvestHit[]): HarvestHit[] {
  const best = new Map<string, HarvestHit>();
  for (const h of found) {
    if (!h.domain) continue;
    const cur = best.get(h.domain);
    if (!cur || (h.employees ?? -1) > (cur.employees ?? -1)) best.set(h.domain, h);
  }
  return Array.from(best.values());
}

const cardOfHit = (h: HarvestHit, followers: number | null): CompanyCard => ({
  name: h.name, domain: h.domain, linkedinUrl: h.linkedinUrl, industry: h.industry, categories: publicTags(h.categories).slice(0, 8), keywords: h.keywords, specialties: h.specialties || [],
  about: h.about || "", type: h.type, size: h.size, employees: h.employees, followers, foundedYear: h.foundedYear, revenue: h.revenue, hq: { city: h.city, state: "", country: h.country },
});

const usualFollowers = (employees: number | null) => (employees == null ? null : Math.round(10 ** (1.227 + 0.995 * Math.log10(1 + employees)) - 1));

type Ranked = Array<{ hit: HarvestHit; fit?: Scored }>;

const slim = (h: HarvestHit): HarvestHit => ({ ...h, about: undefined, specialties: undefined, tech: [], categories: [] });

async function plainPool(c: HarvestCriteria, scope: Scope, saved: string[], total: number, extra: HarvestHit[]): Promise<Ranked> {
  let found: HarvestHit[] = [];
  if (scope === "saved") {
    found = (await Promise.all(chunks(saved).map((d) => run({ ...c, onlyDomains: d }, 0, POOL)))).flatMap((o) => o.hits);
    if (!c.nameQuery) found.sort((a, b) => (b.employees ?? -1) - (a.employees ?? -1));
    found = [...found, ...extra];
  } else {
    const have = new Set(scope === "new" ? saved : []);
    const wide = c.nameQuery || !solrConfigured() || total <= POOL ? c : { ...c, keepDuplicates: true };
    const step = Math.ceil(POOL * SPARE);
    for (let at = 0; at < step * 6; at += step) {
      const { hits } = await run(wide, at, step);
      found.push(...hits.filter((h) => !have.has(h.domain)));
      if (hits.length < step || onePerSite(found).length >= POOL) break;
    }
  }
  return onePerSite(found).slice(0, POOL).map((h) => ({ hit: slim(h) }));
}

async function rankedPool(c: HarvestCriteria, icp: IcpLike & { customerProfile?: string }, ctx: FitContext, scope: Scope, saved: string[], total: number, extra: HarvestHit[]): Promise<Ranked> {
  const terms = rankTerms(fitIcpOf(icp), ctx);
  let found: HarvestHit[] = [];
  if (scope === "saved") {
    const parts = chunks(saved);
    const each = total <= POOL ? POOL : Math.ceil(POOL / Math.max(1, parts.length));
    found = (await Promise.all(parts.map((d) => candidates({ ...c, onlyDomains: d }, terms, d.length, each)))).flat();
  } else {
    const mine = scope === "new" && saved.length && solrConfigured() ? await savedMatches(c, saved) : [];
    const all = await candidates(mine.length ? { ...c, skipDomains: mine } : c, terms, total, POOL);
    const have = scope === "new" ? new Set(saved) : null;
    found = have ? all.filter((h) => !have.has(h.domain)) : all;
  }
  const picked = onePerSite([...found, ...extra]);
  const domains = picked.map((h) => h.domain);
  const fromIndex = picked.every((h) => h.about !== undefined);
  const [matching, main] = fromIndex && domains.length
    ? await Promise.all([run({ ...c, onlyDomains: domains }, 0, domains.length), run({ ...criteriaFrom({}), onlyDomains: domains }, 0, domains.length)]).then((r) => r.map((o) => onePerSite(o.hits)))
    : [[], []];
  const best = new Map(matching.map((h) => [h.domain, h]));
  const hits = picked.map((h) => best.get(h.domain) || h);
  const cards = fromIndex
    ? await followersById(main.map((h) => h.id)).catch(() => null).then((f) => new Map(main.map((h) => [h.domain, cardOfHit(h, f ? f.get(h.id) ?? null : usualFollowers(h.employees))])))
    : await companyCards(domains.slice(0, 300));
  const scores = scoreHits(icp, ctx, hits.map((h) => ({ ...h, employees: cards.get(h.domain)?.employees ?? h.employees, country: cards.get(h.domain)?.hq.country || h.country })), cards);
  return hits.map((h) => ({ hit: slim(h), fit: scores[h.domain] }))
    .sort((a, b) => b.fit.score - a.fit.score || (b.hit.employees ?? -1) - (a.hit.employees ?? -1))
    .slice(0, POOL);
}

type Search = { counts: { all: number; saved: number; new: number }; approx: boolean; pool: Ranked };

async function savedMatches(c: HarvestCriteria, saved: string[]): Promise<string[]> {
  const parts = await Promise.all(chunks(saved).map((d) => solrMatchingDomains(c, d)));
  return Array.from(new Set(parts.flat()));
}

async function beyondPool(c: HarvestCriteria, icp: IcpLike & { customerProfile?: string }, ctx: FitContext, scope: Scope, saved: () => Promise<string[]>, pool: Ranked, offset: number, per: number, scored: boolean): Promise<Ranked> {
  const have = new Set(pool.map((r) => r.hit.domain));
  const mine = scope === "all" ? [] : await saved();
  const rest: HarvestCriteria = scope === "saved"
    ? { ...c, excludeJunk: undefined, onlyDomains: mine.filter((d) => !have.has(d)) }
    : { ...c, skipDomains: Array.from(new Set([...have, ...mine])) };
  const { hits } = await searchSolr(rest, offset, per);
  if (!scored) return hits.map((h) => ({ hit: slim(h) }));
  const cards = new Map(hits.map((h) => [h.domain, cardOfHit(h, usualFollowers(h.employees))]));
  const scores = scoreHits(icp, ctx, hits, cards);
  return hits.map((h) => ({ hit: slim(h), fit: scores[h.domain] })).sort((a, b) => (b.fit?.score ?? 0) - (a.fit?.score ?? 0));
}

function searchFor(companyId: string, listId: string, lists: MyLists, version: string, c: HarvestCriteria, icp: IcpLike & { customerProfile?: string }, ctx: FitContext, scope: Scope, scored: boolean): Promise<Search> {
  return sharedResult(`xsearch2:${companyId}:${hashOf([listId, listId ? "" : lists, version, ruleKey(c), scope, ...(scored ? [fitIcpOf(icp), ctx] : ["plain"])])}`, 2 * MINUTE, DAY / 2, async () => {
    const [saved, all] = await Promise.all([savedDomains(companyId, listId, lists, version), totalOf(c)]);
    const own: HarvestCriteria = { ...c, excludeJunk: undefined };
    const [inBase, missing] = await Promise.all([savedCount(own, saved), notInDatabase(companyId, listId, lists, c, saved)]);
    const extra = scope === "saved" ? await ownRows(companyId, listId, lists, missing.slice(0, POOL)) : [];
    const savedN = inBase + missing.length;
    const counts = { all: all.n, saved: savedN, new: Math.max(0, all.n - savedN) };
    const base = scope === "saved" ? own : c, more = extra;
    return { counts, approx: all.approx, pool: await (scored ? rankedPool(base, icp, ctx, scope, saved, counts[scope], more) : plainPool(base, scope, saved, counts[scope], more)) };
  });
}

async function ratingsFor(companyId: string, domains: string[]): Promise<Record<string, Rating>> {
  const list = Array.from(new Set(domains.filter(Boolean)));
  if (!list.length) return {};
  await connectDB();
  const rows = await CompanyRating.find({ companyId, domain: { $in: list } }).select("domain rating").lean<Array<{ domain: string; rating: Rating }>>();
  return Object.fromEntries(rows.map((r) => [r.domain, r.rating]));
}

type LeadRow = { projectId: string; key: string; accountDomain: string; input?: Record<string, string>; enriched?: Record<string, string> };

function personIds(name: string, linkedin: string): string[] {
  return [`n:${name.toLowerCase()}`, linkedin ? `l:${linkedin.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "")}` : ""].filter(Boolean);
}

async function peopleCounts(base: SdrIdentity, domains: string[]) {
  await connectDB();
  const scope = await talScope(base);
  const m = scope.me;
  const want = new Set(domains);
  const [gate, book, listed, active] = await Promise.all([
    freeGate(m.companyId),
    loadLeadBook(m, false, true),
    BuildLead.find({ projectId: { $in: m.projectIds }, accountDomain: { $in: domains }, companyId: m.companyId }).limit(20_000)
      .select("projectId accountDomain input.full_name input.first_name input.last_name input.linkedin_url enriched.full_name enriched.first_name enriched.last_name enriched.linkedin_url").lean<LeadRow[]>(),
    BuildRun.find({ companyId: m.companyId, projectId: { $in: m.projectIds }, status: { $in: ["queued", "running"] }, name: /^People at / }).select("id").limit(50).lean<Array<{ id: string }>>(),
  ]);
  const counts: Record<string, number> = Object.fromEntries(domains.map((d) => [d, 0]));
  const seen = new Map<string, Set<string>>();
  const add = (domain: string, projectId: string, rawName: string, linkedin: string) => {
    if (!want.has(domain) || !(m.head || inScope(scope, projectId, domain))) return;
    const name = cleanPersonName(rawName);
    if (!name) return;
    const have = seen.get(domain) || new Set<string>();
    seen.set(domain, have);
    const ids = personIds(name, linkedin);
    const dup = ids.some((k) => have.has(k));
    ids.forEach((k) => have.add(k));
    if (!dup) counts[domain] += 1;
  };
  for (const l of book.rows) {
    const domain = normalizeDomain(l.accountDomain);
    if (want.has(domain) && (!gate || gate.domains.has(domain))) add(domain, l.projectId, l.name, l.linkedin);
  }
  for (const l of listed) {
    const val = (k: string) => String(l.input?.[k] || l.enriched?.[k] || "").trim();
    add(l.accountDomain, l.projectId, val("full_name") || `${val("first_name")} ${val("last_name")}`.trim(), val("linkedin_url"));
  }
  const running = active.length ? await BuildAccount.distinct("domain", { runId: { $in: active.map((r) => r.id) }, domain: { $in: domains } }) as string[] : [];
  return { counts, running };
}

type ValueRow = { runId: string; domain: string; input?: Record<string, string>; enriched?: Record<string, string>; estimated?: Record<string, string>; tried?: string[] };
type FoundValue = { value: string; state: "found" | "estimated" | "finding" | "none" };

async function foundValues(m: SdrIdentity, domains: string[]): Promise<Record<string, Record<string, FoundValue>>> {
  await connectDB();
  const paths = ENRICH_MENU_KEYS.flatMap((k) => [`input.${k}`, `enriched.${k}`, `estimated.${k}`]);
  const rows = await BuildAccount.find({ companyId: m.companyId, projectId: { $in: m.projectIds }, domain: { $in: domains }, excluded: { $in: ["", null] } }).sort({ updatedAt: -1 }).limit(5_000)
    .select(["runId", "domain", "tried", ...paths].join(" ")).lean<ValueRow[]>();
  const runs = await BuildRun.find({ id: { $in: Array.from(new Set(rows.map((r) => r.runId))) }, companyId: m.companyId }).select("id status fields.accounts").lean<Array<{ id: string; status: string; fields?: { accounts?: string[] } }>>();
  const byId = new Map(runs.map((r) => [r.id, r]));
  const rank = { found: 3, estimated: 2, finding: 1, none: 0 };
  const out: Record<string, Record<string, FoundValue>> = Object.fromEntries(domains.map((d) => [d, {}]));
  for (const r of rows) {
    const run = byId.get(r.runId);
    for (const k of ENRICH_MENU_KEYS) {
      const text = (v?: string) => String(v || "").trim();
      const asked = !!run?.fields?.accounts?.includes(k);
      const next: FoundValue | null = text(r.input?.[k]) ? { value: text(r.input?.[k]), state: "found" }
        : !asked ? null
        : text(r.enriched?.[k]) ? { value: text(r.enriched?.[k]), state: "found" }
        : text(r.estimated?.[k]) ? { value: text(r.estimated?.[k]), state: "estimated" }
        : (run?.status === "queued" || run?.status === "running") ? { value: "", state: "finding" }
        : { value: "", state: "none" };
      const cur = out[r.domain]?.[k];
      if (next && out[r.domain] && (!cur || rank[next.state] > rank[cur.state])) out[r.domain][k] = next;
    }
  }
  return out;
}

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
    const ids = personIds(name, linkedin);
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

  if (action === "peopleCounts") {
    const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : []).map((d) => normalizeDomain(String(d || ""))).filter(Boolean))).slice(0, 200);
    if (!domains.length || !m.projectIds.length) return NextResponse.json({ counts: Object.fromEntries(domains.map((d) => [d, 0])), running: [] });
    return NextResponse.json(await peopleCounts(m, domains));
  }

  if (action === "values") {
    const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : []).map((d) => normalizeDomain(String(d || ""))).filter(Boolean))).slice(0, 200);
    return NextResponse.json({ values: domains.length && m.projectIds.length ? await foundValues(m, domains) : {} });
  }

  if (action === "search") {
    if (!harvestDbConfigured()) return bad(NO_DB, 503);
    const icp = (body.icp && typeof body.icp === "object" ? body.icp : {}) as IcpLike;
    const criteria = criteriaFrom({ ...icp, criteria: Array.from(new Set([...(icp.criteria || []), "size", "geography", "workforce"])) });
    const nameQuery = String(body.q || "").trim().slice(0, 80);
    if (nameQuery.length >= 2) criteria.nameQuery = nameQuery;
    criteria.excludeJunk = true;
    const free = await isFreePlan(m.companyId);
    const scope: Scope = body.scope === "new" || body.scope === "saved" ? body.scope : "all";
    const listId = (await openListIds(m.companyId, m.projectIds, body.listId)).join(",");
    const lists: MyLists = body.myLists === true ? [...m.projectIds].sort() : null;
    const scored = body.score === true;
    const offset = Math.max(0, Math.min(10_000_000, Math.round(Number(body.offset) || 0)));
    const limit = free ? PREVIEW_COMPANIES : null;
    if (limit !== null && offset >= limit) return NextResponse.json({ total: 0, approx: false, hits: [], ratings: {}, limit, next: offset });
    const per = Math.max(1, Math.min(PER, Math.round(Number(body.per) || PER), limit === null ? PER : limit - offset));
    try {
      const [ctx, version] = await Promise.all([contextFor(m.companyId, String(body.profileId || "own")), listVersion(m.companyId, listId, lists)]);
      const [first, records] = await Promise.all([searchFor(m.companyId, listId, lists, version, criteria, icp as IcpLike & { customerProfile?: string }, ctx, scope, scored), recordCount(criteria)]);
      const pool = first.pool;
      const later = first.approx ? await totalOf(criteria) : null;
      const approx = later ? later.approx : first.approx;
      const found = later ? { ...first.counts, all: later.n, new: Math.max(0, later.n - first.counts.saved) } : first.counts;
      const counts = { ...found, ...(records ? { records } : {}) };
      const more = solrConfigured() && found[scope] > pool.length && (!approx || pool.length >= POOL / 2);
      const reachable = more ? found[scope] : pool.length;
      let rows = pool.slice(offset, offset + per);
      if (more && limit === null && rows.length < per && offset + rows.length < reachable) {
        const mine = async () => {
          const saved = await savedDomains(m.companyId, listId, lists, version);
          const base = scope === "saved" ? { ...criteria, excludeJunk: undefined } : criteria;
          return sharedResult(`xmine:${m.companyId}:${hashOf([listId, listId ? "" : lists, version, ruleKey(base)])}`, 2 * MINUTE, DAY / 2, () => savedMatches(base, saved));
        };
        const past = Math.max(0, offset - pool.length), have = new Set(pool.map((x) => x.hit.domain));
        const left = scope === "saved" ? (await mine()).filter((d) => !have.has(d)).length : Infinity;
        if (past < left) rows = [...rows, ...await beyondPool(criteria, icp as IcpLike & { customerProfile?: string }, ctx, scope, mine, pool, Math.max(0, offset - pool.length), per - rows.length, scored)];
        if (scope === "saved" && rows.length < per) {
          const missing = await sharedResult(`xmissing:${m.companyId}:${hashOf([listId, listId ? "" : lists, version, ruleKey(criteria)])}`, 2 * MINUTE, DAY / 2, async () => notInDatabase(m.companyId, listId, lists, criteria, await savedDomains(m.companyId, listId, lists, version)));
          const rest = missing.filter((d) => !have.has(d)), from = Math.max(0, past - left);
          const own = await ownRows(m.companyId, listId, lists, rest.slice(from, from + per - rows.length));
          const fits = scored ? scoreHits(icp as IcpLike & { customerProfile?: string }, ctx, own, new Map(own.map((h) => [h.domain, cardOfHit(h, usualFollowers(h.employees))]))) : {};
          rows = [...rows, ...own.map((h) => ({ hit: slim(h), ...(fits[h.domain] ? { fit: fits[h.domain] } : {}) }))];
        }
      }
      const hits = rows.map((r) => r.hit);
      const next = offset + hits.length;
      const [cards, ratings] = await Promise.all([
        companyCards(hits.map((h) => h.domain), 2_000).catch(() => new Map<string, CompanyCard>()),
        ratingsFor(m.companyId, hits.map((h) => h.domain)),
      ]);
      return NextResponse.json({
        total: found[scope], approx: scope !== "saved" && approx, counts, hits, next, limit, per: PER,
        ratings,
        scores: Object.fromEntries(rows.flatMap((r) => (r.fit ? [[r.hit.domain, r.fit]] : []))),
        ranked: reachable,
        ...(offset === 0 && per > 1 ? { fits: (limit === null ? pool : pool.slice(0, limit)).map((r) => ({ domain: r.hit.domain, name: r.hit.name, score: r.fit?.score ?? 0 })) } : {}),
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
