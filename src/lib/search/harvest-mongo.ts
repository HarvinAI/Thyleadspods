import { masterCompanies } from "@/lib/models/master-company";
import { keywordSearchKeys } from "@/lib/enterprise/keywords";
import { escapeRegex, parseRevenue, revenueOverlaps, type HarvestCriteria } from "@/lib/search/harvest-criteria";

// Harvest search straight on MongoDB (master_companies), used when Solr isn't configured (no SOLR_URL).
// Exact filters only, biggest companies first; free-text terms are case-insensitive substring matches.
// Fine for testing; Solr (lib/search/solr.ts) adds relevance ranking, fast counts and one-per-domain.

export type HarvestHit = {
  id: string; name: string; domain: string; linkedinUrl: string; industry: string; employees: number | null; size: string;
  revenue: string; country: string; city: string; foundedYear: number | null; type: string;
  tech: string[]; keywords: string[]; parent: string; staffTop: string; categories: string[];
};
// total: exact count, or null when not known yet; atLeast: a lower bound shown as "10,000+" while the exact
// count runs separately (action "count").
export type HarvestResult = { engine: "solr" | "mongo"; total: number | null; atLeast?: number; hits: HarvestHit[]; tookMs: number };

type Row = {
  _id: unknown; name?: string; domain?: string; linkedinUrl?: string; industry?: string; employeesOnLinkedin?: number | null; size?: string;
  revenueRange?: string; foundedYear?: number | null; type?: string; categories?: string[];
  hq?: { countryCode?: string; city?: string }; tech?: { items?: Array<{ name?: string }> }; keywords?: { list?: string[] };
  corp?: { parent?: { name?: string } }; workforce?: { topCountry?: string };
};

export function hitFrom(r: Row): HarvestHit {
  return {
    id: String(r._id), name: r.name || "", domain: r.domain || "", linkedinUrl: r.linkedinUrl || "", industry: r.industry || "",
    employees: typeof r.employeesOnLinkedin === "number" ? r.employeesOnLinkedin : null, size: r.size || "", revenue: r.revenueRange || "",
    country: r.hq?.countryCode || "", city: r.hq?.city || "", foundedYear: typeof r.foundedYear === "number" ? r.foundedYear : null, type: r.type || "",
    tech: (r.tech?.items || []).map((t) => t.name || "").filter(Boolean).slice(0, 12), keywords: (r.keywords?.list || []).slice(0, 10),
    parent: r.corp?.parent?.name || "", staffTop: r.workforce?.topCountry || "", categories: r.categories || [],
  };
}

const FIELDS = "name domain linkedinUrl industry employeesOnLinkedin size revenueRange foundedYear type categories hq.countryCode hq.city tech.items.name keywords.list corp.parent.name workforce.topCountry";

// revenueRange values, cached: a revenue filter becomes `revenueRange $in [matching values]`.
// Not distinct(): revenueRange has no index, so distinct reads all 8M+ companies (over 45 s, which broke every
// search with a revenue filter). Blitz uses a fixed set of buckets; a small random sample ($sample is cheap)
// adds any other spelling that exists.
const KNOWN_REVENUE = ["<$1M", "$1M-$10M", "$10M-$50M", "$50M-$100M", "$100M-$1B", "$1B+"];
let revCache: { at: number; values: string[] } | null = null;
async function revenueValues(): Promise<string[]> {
  if (revCache && Date.now() - revCache.at < 24 * 3600_000) return revCache.values;
  const MC = await masterCompanies();
  const seen = await MC.aggregate<{ _id: unknown }>([{ $sample: { size: 5000 } }, { $group: { _id: "$revenueRange" } }]).option({ maxTimeMS: 5_000 }).catch(() => []);
  const values = [...new Set([...KNOWN_REVENUE, ...seen.map((d) => d._id).filter((v): v is string => typeof v === "string" && !!v.trim())])];
  revCache = { at: Date.now(), values };
  return values;
}

export async function mongoFilter(c: HarvestCriteria): Promise<Record<string, unknown>> {
  const and: Array<Record<string, unknown>> = [];
  if (c.industries.length) and.push({ industry: { $in: c.industries } });
  if (c.countries.length) and.push({ "hq.countryCode": { $in: c.countries } });
  if (c.excludeCountries?.length) and.push({ "hq.countryCode": { $nin: c.excludeCountries } });
  if (c.empMin !== null || c.empMax !== null) {
    const r: Record<string, number> = {};
    if (c.empMin !== null) r.$gte = c.empMin;
    if (c.empMax !== null) r.$lte = c.empMax;
    and.push({ employeesOnLinkedin: r });
  }
  if (c.revMin !== null || c.revMax !== null) {
    const ok = (await revenueValues()).filter((v) => revenueOverlaps(parseRevenue(v), c.revMin, c.revMax));
    and.push({ revenueRange: { $in: ok } });
  }
  if (c.tech.length) and.push({ "tech.items.name": { $in: c.tech.map((t) => new RegExp(`^${escapeRegex(t)}$`, "i")) } });
  if (c.terms.length) {
    // Category terms are looked up in keywords.list (indexed; lowercase singular phrases built from the site,
    // specialties and about): exact phrase, or a longer phrase starting with it ("payment gateway" also matches
    // "payment gateway integration"). A "contains" search over name/about/site text can't use any index and
    // reads millions of companies, which timed out, so it is not used here (Solr handles full-text matching).
    const keys = [...new Set(c.terms.flatMap(keywordSearchKeys))];
    if (keys.length) and.push({ "keywords.list": { $in: keys.flatMap((k) => [k, new RegExp(`^${escapeRegex(k)} `)]) } });
  }
  return and.length ? { $and: and } : {};
}

const TIMEOUT_RX = /exceeded time limit|MaxTimeMSExpired|operation exceeded/i;

// Counting every match of a broad filter on 8M+ companies can take minutes (the index alone is > 1 GB, more than
// MongoDB's cache), so the search only counts up to QUICK_CAP (stops early, fast) and the page asks for the exact
// total separately (exactCount, up to 2 minutes). Exact totals are cached for an hour per filter.
const QUICK_CAP = 10_000;
const exactCache = new Map<string, { at: number; total: number }>();
const cacheKey = (f: Record<string, unknown>) => JSON.stringify(f, (_k, v) => (v instanceof RegExp ? `/${v.source}/${v.flags}` : v));
function cachedTotal(f: Record<string, unknown>): number | null {
  const c = exactCache.get(cacheKey(f));
  return c && Date.now() - c.at < 3600_000 ? c.total : null;
}

async function quickCount(filter: Record<string, unknown>): Promise<{ total: number | null; atLeast?: number }> {
  const MC = await masterCompanies();
  const cached = cachedTotal(filter);
  if (cached !== null) return { total: cached };
  if (Object.keys(filter).length === 0) return { total: await MC.estimatedDocumentCount() };
  try {
    const n = await MC.collection.countDocuments(filter, { limit: QUICK_CAP + 1, maxTimeMS: 8_000 });
    return n > QUICK_CAP ? { total: null, atLeast: QUICK_CAP } : { total: n };
  } catch {
    return { total: null };
  }
}

export async function exactCount(c: HarvestCriteria): Promise<{ total: number | null; tookMs: number; error?: string }> {
  const t0 = Date.now();
  const MC = await masterCompanies();
  const filter = await mongoFilter(c);
  const cached = cachedTotal(filter);
  if (cached !== null) return { total: cached, tookMs: 0 };
  try {
    const total = Object.keys(filter).length === 0 ? await MC.estimatedDocumentCount() : await MC.collection.countDocuments(filter, { maxTimeMS: 120_000 });
    exactCache.set(cacheKey(filter), { at: Date.now(), total });
    if (exactCache.size > 500) exactCache.delete(exactCache.keys().next().value as string);
    return { total, tookMs: Date.now() - t0 };
  } catch (e) {
    const msg = e instanceof Error && TIMEOUT_RX.test(e.message) ? "Counting took over 2 minutes, so it stopped." : (e instanceof Error ? e.message : "Count failed");
    return { total: null, tookMs: Date.now() - t0, error: msg };
  }
}

export async function searchMongo(c: HarvestCriteria, offset: number, limit: number): Promise<HarvestResult> {
  const t0 = Date.now();
  const MC = await masterCompanies();
  const filter = await mongoFilter(c);
  // The sort matches the indexes { industry | hq.countryCode | -, employeesOnLinkedin: -1, _id: 1 }, so MongoDB
  // walks the biggest companies first and stops after `limit` (no in-memory sort over millions).
  const find = MC.find(filter).sort({ employeesOnLinkedin: -1, _id: 1 }).skip(offset).limit(limit).select(FIELDS).lean<Row[]>().maxTimeMS(15_000);
  const count = quickCount(filter);
  try {
    const [rows, cnt] = await Promise.all([find, count]);
    return { engine: "mongo", ...cnt, hits: rows.map(hitFrom), tookMs: Date.now() - t0 };
  } catch (e) {
    if (e instanceof Error && TIMEOUT_RX.test(e.message)) {
      throw new Error("The harvest database took more than 15 seconds for this search, so it was stopped. Try fewer filters at once (for example drop revenue or technologies), or pick industries or countries. Right after a deploy the search indexes may still be building; try again in a few minutes.");
    }
    throw e;
  }
}
