import { masterCompanies } from "@/lib/models/master-company";
import { escapeRegex, parseRevenue, revenueOverlaps, type HarvestCriteria } from "@/lib/search/harvest-criteria";

// Harvest search straight on MongoDB (master_companies), used when Solr isn't configured (no SOLR_URL).
// Exact filters only, biggest companies first; free-text terms are case-insensitive substring matches.
// Fine for testing; Solr (lib/search/solr.ts) adds relevance ranking, fast counts and one-per-domain.

export type HarvestHit = {
  id: string; name: string; domain: string; linkedinUrl: string; industry: string; employees: number | null; size: string;
  revenue: string; country: string; city: string; foundedYear: number | null; type: string;
  tech: string[]; keywords: string[]; parent: string; staffTop: string; categories: string[];
};
export type HarvestResult = { engine: "solr" | "mongo"; total: number | null; hits: HarvestHit[]; tookMs: number };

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

// Distinct revenueRange values (a few dozen), cached: a revenue filter becomes `revenueRange $in [matching values]`.
let revCache: { at: number; values: string[] } | null = null;
async function revenueValues(): Promise<string[]> {
  if (revCache && Date.now() - revCache.at < 3600_000) return revCache.values;
  const MC = await masterCompanies();
  const values = (await MC.distinct("revenueRange")).filter((v): v is string => typeof v === "string" && !!v.trim());
  revCache = { at: Date.now(), values };
  return values;
}

export async function mongoFilter(c: HarvestCriteria): Promise<Record<string, unknown>> {
  const and: Array<Record<string, unknown>> = [];
  if (c.industries.length) and.push({ industry: { $in: c.industries } });
  if (c.countries.length) and.push({ "hq.countryCode": { $in: c.countries } });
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
    const ors: Array<Record<string, unknown>> = [];
    for (const t of c.terms) {
      const rx = new RegExp(escapeRegex(t), "i");
      ors.push({ "keywords.list": rx }, { specialties: rx }, { name: rx }, { "site.title": rx }, { "site.description": rx }, { about: rx });
    }
    and.push({ $or: ors });
  }
  return and.length ? { $and: and } : {};
}

const TIMEOUT_RX = /exceeded time limit|MaxTimeMSExpired|operation exceeded/i;

export async function searchMongo(c: HarvestCriteria, offset: number, limit: number): Promise<HarvestResult> {
  const t0 = Date.now();
  const MC = await masterCompanies();
  const filter = await mongoFilter(c);
  // The sort matches the indexes { industry | hq.countryCode | -, employeesOnLinkedin: -1, _id: 1 }, so MongoDB
  // walks the biggest companies first and stops after `limit` (no in-memory sort over millions).
  const find = MC.find(filter).sort({ employeesOnLinkedin: -1, _id: 1 }).skip(offset).limit(limit).select(FIELDS).lean<Row[]>().maxTimeMS(30_000);
  // An exact count of a broad filter can still take long on 8M+ companies; give up after 10 s and show "—".
  const count = MC.countDocuments(filter).maxTimeMS(10_000).catch(() => null);
  try {
    const [rows, total] = await Promise.all([find, count]);
    return { engine: "mongo", total, hits: rows.map(hitFrom), tookMs: Date.now() - t0 };
  } catch (e) {
    if (e instanceof Error && TIMEOUT_RX.test(e.message)) {
      throw new Error("The harvest database took too long for this search. Its new search indexes may still be building after the deploy (this can take a while on 8M companies); try again in a few minutes. If it keeps happening, narrow the search (pick industries or countries), or use Solr.");
    }
    throw e;
  }
}
