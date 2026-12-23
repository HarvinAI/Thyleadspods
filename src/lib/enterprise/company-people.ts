import { Types } from "mongoose";
import { financePersona, financeTitles } from "@/lib/models/people-harvest";
import { masterCompanies } from "@/lib/models/master-company";
import { solrConfigured, solrIdsByDomain } from "@/lib/search/solr";
import { blitzPeopleSearch, comparePriority, peopleFilters, priorityOf, storePeople, titleGroups, type BatchCompany } from "@/lib/enterprise/people-harvest";

export const publicTags = (list?: string[]) => (list || []).filter((t) => t && !/_|\(all companies\)/i.test(t));

const FALSE_TECH = new Set(["manager"]);

export type SavedTitle = { title: string; priority: string };

export type CompanyPerson = {
  id: string; name: string; title: string; headline: string; linkedinUrl: string; photo: string;
  location: string; matchedTitles: string[]; priorities: string[]; firstSeenAt: string | null;
};

export type CompanyDetail = {
  id: string; name: string; domain: string; website: string; linkedinUrl: string; industry: string; categories: string[];
  about: string; specialties: string[]; type: string; size: string; employees: number | null; followers: number | null;
  foundedYear: number | null; revenue: string; hq: { city: string; state: string; country: string; region: string };
  tech: string[]; techItems: Array<{ name: string; category: string }>; keywords: string[]; parent: { name: string; domain: string } | null; ultimate: { name: string; domain: string } | null;
  siteDescription: string; lastSeenAt: string | null;
};

export type GroupResult = {
  source: "stored" | "live" | "none";
  people: CompanyPerson[];
  fetched: number; inserted: number; queries: number;
  recordsLeft: number | null; error: string;
};

const s = (v: unknown) => (typeof v === "string" ? v : "");
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : null);
const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function savedTitles(): Promise<SavedTitle[]> {
  const T = await financeTitles();
  const rows = (await T.find({}).sort({ createdAt: 1, _id: 1 }).select("title meta").lean<Array<{ title: string; meta?: Record<string, unknown> }>>())
    .map((t) => ({ title: t.title, priority: priorityOf(t.meta) }));
  return rows.map((r, i) => ({ r, i })).sort((a, b) => comparePriority(a.r.priority, b.r.priority) || a.i - b.i).map((x) => x.r);
}

type MasterRow = {
  _id: Types.ObjectId; name?: string; domain?: string; website?: string; linkedinUrl: string; linkedinId?: number | null; industry?: string; categories?: string[];
  about?: string; specialties?: string[]; type?: string; size?: string; employeesOnLinkedin?: number | null; followers?: number | null; foundedYear?: number | null;
  revenueRange?: string; hq?: { city?: string; state?: string; countryCode?: string; countryName?: string; region?: string };
  tech?: { items?: Array<{ name?: string; category?: string }> }; keywords?: { list?: string[] }; site?: { description?: string; ogDescription?: string; ldDescription?: string };
  corp?: { parent?: { name?: string; domain?: string }; ultimate?: { name?: string; domain?: string } }; lastSeenAt?: Date | null;
};

async function masterRow(id: string): Promise<MasterRow | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  return (await masterCompanies()).findById(id).lean<MasterRow | null>();
}

export async function companyDetailByDomain(domain: string): Promise<CompanyDetail | null> {
  const d = domain.trim().toLowerCase();
  if (!d) return null;
  const [id] = solrConfigured() ? await solrIdsByDomain([d]).catch(() => []) : [];
  const c = (id ? await masterRow(id) : null) || await (await masterCompanies()).findOne({ domain: d }).sort({ employeesOnLinkedin: -1 }).lean<MasterRow | null>();
  return c ? detailOf(c) : null;
}

export async function companyDetail(id: string): Promise<CompanyDetail | null> {
  const c = await masterRow(id);
  return c ? detailOf(c) : null;
}

function detailOf(c: MasterRow): CompanyDetail {
  const rel = (r?: { name?: string; domain?: string }) => (r && (r.name || r.domain) ? { name: s(r.name), domain: s(r.domain) } : null);
  return {
    id: String(c._id), name: s(c.name), domain: s(c.domain), website: s(c.website), linkedinUrl: s(c.linkedinUrl), industry: s(c.industry),
    categories: publicTags(c.categories), about: s(c.about), specialties: c.specialties || [], type: s(c.type), size: s(c.size),
    employees: c.employeesOnLinkedin ?? null, followers: c.followers ?? null, foundedYear: c.foundedYear ?? null, revenue: s(c.revenueRange),
    hq: { city: s(c.hq?.city), state: s(c.hq?.state), country: s(c.hq?.countryName) || s(c.hq?.countryCode), region: s(c.hq?.region) },
    tech: (c.tech?.items || []).map((t) => s(t.name)).filter(Boolean),
    techItems: (c.tech?.items || []).map((t) => ({ name: s(t.name), category: s(t.category) })).filter((t) => t.name && !FALSE_TECH.has(t.name.toLowerCase())), keywords: c.keywords?.list || [],
    parent: rel(c.corp?.parent), ultimate: rel(c.corp?.ultimate),
    siteDescription: s(c.site?.description) || s(c.site?.ogDescription) || s(c.site?.ldDescription), lastSeenAt: iso(c.lastSeenAt),
  };
}

type PersonRow = {
  _id: Types.ObjectId; name?: string; title?: string; headline?: string; linkedinUrl: string; photo?: string;
  location?: { city?: string; state?: string; countryCode?: string }; matchedTitles?: string[]; priorities?: string[]; firstSeenAt?: Date;
};

const personOut = (p: PersonRow): CompanyPerson => ({
  id: String(p._id), name: s(p.name), title: s(p.title), headline: s(p.headline), linkedinUrl: p.linkedinUrl, photo: s(p.photo),
  location: [p.location?.city, p.location?.state, p.location?.countryCode].filter(Boolean).join(", "),
  matchedTitles: p.matchedTitles || [], priorities: p.priorities || [], firstSeenAt: iso(p.firstSeenAt),
});

const PERSON_FIELDS = "name title headline linkedinUrl photo location matchedTitles priorities firstSeenAt";

function titleMatch(titles: string[]): Record<string, unknown> {
  const keys = titles.map((t) => t.replace(/[[\]]/g, "").trim()).filter(Boolean);
  return { $or: [{ matchedTitles: { $in: titles } }, ...(keys.length ? [{ title: { $regex: keys.map(escape).join("|"), $options: "i" } }] : [])] };
}

export async function storedPeople(id: string, titles?: string[]): Promise<CompanyPerson[]> {
  if (!Types.ObjectId.isValid(id)) return [];
  const q: Record<string, unknown> = { companyId: new Types.ObjectId(id), ...(titles?.length ? titleMatch(titles) : {}) };
  const rows = await (await financePersona()).find(q).sort({ connections: -1, _id: 1 }).limit(500).select(PERSON_FIELDS).lean<PersonRow[]>();
  return rows.map(personOut);
}

const MAX_PER_QUERY = 50;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function blitzError(status: number, message: string): string {
  if (status === 402) return `Blitz records for this cycle are used up. ${message}`.trim();
  if (status === 401 || status === 403) return "Blitz rejected the API key (BLITZ_API_KEY).";
  if (status === 429) return "Blitz is rate-limiting us right now. Try again in a minute.";
  if (status === 0) return message || "Blitz did not respond.";
  return `Blitz refused the request (${status})${message ? `: ${message}` : ""}.`;
}

export async function findPeopleForGroup(id: string, titles: string[], opts: { live: boolean; priority: string }): Promise<GroupResult> {
  const empty: GroupResult = { source: "none", people: [], fetched: 0, inserted: 0, queries: 0, recordsLeft: null, error: "" };
  const clean = Array.from(new Set(titles.map((t) => t.trim()).filter(Boolean)));
  if (!clean.length) return empty;

  const stored = await storedPeople(id, clean);
  if (stored.length && !opts.live) return { ...empty, source: "stored", people: stored };

  if (!(process.env.BLITZ_API_KEY || "").trim()) return { ...empty, source: stored.length ? "stored" : "none", people: stored, error: "BLITZ_API_KEY isn't set on the server, so only stored people can be shown." };
  const c = await masterRow(id);
  if (!c) return { ...empty, error: "Company not found." };
  if (!c.linkedinUrl) return { ...empty, source: stored.length ? "stored" : "none", people: stored, error: "This company has no LinkedIn page on record, so Blitz can't search it." };

  const batch: BatchCompany[] = [{ id: String(c._id), url: c.linkedinUrl, lid: typeof c.linkedinId === "number" ? c.linkedinId : null, domain: s(c.domain), name: s(c.name), emp: c.employeesOnLinkedin ?? 0 }];
  const country = s(c.hq?.countryCode).toUpperCase();
  let fetched = 0, inserted = 0, queries = 0, recordsLeft: number | null = null, error = "";
  for (const group of titleGroups(clean)) {
    let res = await blitzPeopleSearch(peopleFilters(batch, group), MAX_PER_QUERY, null);
    if (res.status === 429) { await sleep(3_000); res = await blitzPeopleSearch(peopleFilters(batch, group), MAX_PER_QUERY, null); }
    queries++;
    if (res.status !== 200 || !res.json) { error = blitzError(res.status, s(res.json?.message)); break; }
    const rows = res.json.results || [];
    fetched += rows.length;
    const r = await storePeople(rows, group, country, batch, opts.priority);
    inserted += r.inserted;
    if (typeof res.json.fair_usage?.records_remaining === "number") recordsLeft = res.json.fair_usage.records_remaining;
  }
  const people = await storedPeople(id, clean);
  return { source: people.length ? (fetched ? "live" : "stored") : "none", people, fetched, inserted, queries, recordsLeft, error };
}

export type CompanyCard = {
  name: string; domain: string; linkedinUrl: string; industry: string; categories: string[]; keywords: string[]; specialties: string[];
  about: string; type: string; size: string; employees: number | null; followers: number | null; foundedYear: number | null; revenue: string;
  hq: { city: string; state: string; country: string };
};

export async function companyCards(domains: string[], maxMs = 8_000): Promise<Map<string, CompanyCard>> {
  const list = Array.from(new Set(domains.map((d) => d.trim().toLowerCase()).filter(Boolean))).slice(0, 300);
  const out = new Map<string, CompanyCard>();
  if (!list.length) return out;
  const ids = solrConfigured() ? await solrIdsByDomain(list).catch(() => []) : [];
  const rows = await (await masterCompanies()).find(ids.length ? { _id: { $in: ids } } : { domain: { $in: list } })
    .select("name domain linkedinUrl industry categories about specialties type size employeesOnLinkedin followers foundedYear revenueRange hq keywords.list site.description site.ogDescription")
    .sort({ employeesOnLinkedin: -1 }).lean<MasterRow[]>().maxTimeMS(maxMs);
  for (const c of rows) {
    const d = s(c.domain);
    if (!d || out.has(d)) continue;
    const about = s(c.about) || s(c.site?.description) || s(c.site?.ogDescription);
    out.set(d, {
      name: s(c.name), domain: d, linkedinUrl: s(c.linkedinUrl), industry: s(c.industry), categories: publicTags(c.categories).slice(0, 8),
      keywords: (c.keywords?.list || []).slice(0, 12), specialties: (c.specialties || []).slice(0, 12), about: about.slice(0, 1200), type: s(c.type), size: s(c.size),
      employees: c.employeesOnLinkedin ?? null, followers: c.followers ?? null, foundedYear: c.foundedYear ?? null, revenue: s(c.revenueRange),
      hq: { city: s(c.hq?.city), state: s(c.hq?.state), country: s(c.hq?.countryName) || s(c.hq?.countryCode) },
    });
  }
  return out;
}

export async function followersById(ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await (await masterCompanies()).find({ _id: { $in: ids } }).select("followers").lean<Array<{ _id: unknown; followers?: number | null }>>().maxTimeMS(5_000);
  return new Map(rows.filter((r) => typeof r.followers === "number").map((r) => [String(r._id), r.followers as number]));
}
