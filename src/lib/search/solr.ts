import { hitFrom, type HarvestHit, type HarvestResult } from "@/lib/search/harvest-mongo";
import { parseRevenue, type HarvestCriteria } from "@/lib/search/harvest-criteria";

// Apache Solr engine for harvest search (docs/SOLR-SEARCH-PLAN.md). A collection/core (SOLR_COLLECTION,
// default "companies") created from Solr's built-in _default configset: every field below uses one of its
// dynamic field types, so no schema has to be uploaded:
//   *_s string · *_ss strings · *_i int · *_l long · *_b boolean · *_dt date · *_txt_en English text (stemmed).
// Env: SOLR_URL (e.g. http://solr:8983/solr), optional SOLR_USER / SOLR_PASSWORD (basic auth), SOLR_COLLECTION.
// The search copy is filled and kept current by lib/search/solr-sync.ts. MongoDB stays the source of truth.

export const solrConfigured = () => !!(process.env.SOLR_URL || "").trim();
const base = () => `${(process.env.SOLR_URL || "").trim().replace(/\/+$/, "")}/${encodeURIComponent((process.env.SOLR_COLLECTION || "companies").trim())}`;
function headers(json = true): Record<string, string> {
  const h: Record<string, string> = json ? { "Content-Type": "application/json" } : {};
  const u = process.env.SOLR_USER || "";
  if (u) h.Authorization = `Basic ${Buffer.from(`${u}:${process.env.SOLR_PASSWORD || ""}`).toString("base64")}`;
  return h;
}

async function solrFetch(path: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 20_000);
  try {
    const r = await fetch(`${base()}${path}`, { ...init, signal: ctrl.signal, cache: "no-store", headers: { ...headers(init.method === "POST"), ...(init.headers as Record<string, string> || {}) } });
    const text = await r.text();
    let json: Record<string, unknown> | null = null;
    try { json = JSON.parse(text); } catch { /* Solr returns HTML on some errors */ }
    if (!r.ok) {
      const msg = (json?.error as { msg?: string } | undefined)?.msg || text.slice(0, 200) || `HTTP ${r.status}`;
      throw new Error(`Solr ${r.status}: ${msg}`);
    }
    return json || {};
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("Solr did not respond in time");
    throw e;
  } finally {
    clearTimeout(t);
  }
}

// ---------- documents ----------

type Company = {
  _id: unknown; name?: string; domain?: string; linkedinUrl?: string; industry?: string; categories?: string[]; employeesOnLinkedin?: number | null;
  size?: string; revenueRange?: string; foundedYear?: number | null; type?: string; about?: string; specialties?: string[]; lastSeenAt?: Date | string | null;
  hq?: { countryCode?: string; city?: string; region?: string };
  tech?: { items?: Array<{ name?: string; category?: string }> };
  keywords?: { list?: string[] };
  site?: { title?: string; description?: string; h1?: string[] };
  corp?: { parent?: { name?: string; companyId?: unknown; relation?: string }; ultimate?: { companyId?: unknown }; status?: string };
  workforce?: { topCountry?: string; distribution?: Array<{ country?: string; pct?: number }>; hqMismatch?: boolean };
};

const BIG = 9_000_000_000_000_000; // stand-in for an open revenue top in a long field

export function toSolrDoc(c: Company): Record<string, unknown> {
  const rev = parseRevenue(c.revenueRange);
  const tech = (c.tech?.items || []).map((t) => (t.name || "").trim()).filter(Boolean);
  const doc: Record<string, unknown> = {
    id: String(c._id),
    name_s: c.name || "", name_txt_en: c.name || "",
    domain_s: c.domain || "", linkedin_s: c.linkedinUrl || "",
    industry_s: c.industry || "", categories_ss: c.categories || [],
    size_s: c.size || "", rev_s: c.revenueRange || "", type_s: c.type || "",
    hq_country_s: c.hq?.countryCode || "", hq_city_s: c.hq?.city || "", hq_region_s: c.hq?.region || "",
    tech_ss: tech, tech_lc_ss: tech.map((t) => t.toLowerCase()),
    tech_cat_ss: Array.from(new Set((c.tech?.items || []).map((t) => (t.category || "").trim()).filter(Boolean))),
    keywords_ss: c.keywords?.list || [], kw_txt_en: (c.keywords?.list || []).join(" · "),
    spec_txt_en: (c.specialties || []).join(" · "),
    site_txt_en: [c.site?.title, c.site?.description, ...(c.site?.h1 || [])].filter(Boolean).join(" · "),
    about_txt_en: (c.about || "").slice(0, 2000),
    parent_s: c.corp?.parent?.name || "", parent_id_s: c.corp?.parent?.companyId ? String(c.corp.parent.companyId) : "",
    ultimate_id_s: c.corp?.ultimate?.companyId ? String(c.corp.ultimate.companyId) : "", relation_s: c.corp?.parent?.relation || "", corp_status_s: c.corp?.status || "",
    staff_top_s: c.workforce?.topCountry || "",
    staff_ss: (c.workforce?.distribution || []).filter((d) => d.country && d.country !== "unknown" && (d.pct || 0) >= 10).map((d) => d.country as string),
  };
  // No domain -> no domain_s at all, so the one-per-domain collapse leaves these companies alone (an empty
  // string would collapse every domain-less company into one).
  if (!c.domain) delete doc.domain_s;
  if (typeof c.employeesOnLinkedin === "number") doc.emp_i = c.employeesOnLinkedin;
  if (typeof c.foundedYear === "number") doc.founded_i = c.foundedYear;
  if (rev) { doc.rev_min_l = Math.round(rev[0]); doc.rev_max_l = Number.isFinite(rev[1]) ? Math.round(rev[1]) : BIG; }
  if (typeof c.workforce?.hqMismatch === "boolean") doc.mismatch_b = c.workforce.hqMismatch;
  if (c.lastSeenAt) doc.seen_dt = new Date(c.lastSeenAt).toISOString();
  return doc;
}

// Fields toSolrDoc reads (used by the sync's Mongo projection).
export const SOLR_SOURCE_FIELDS = "name domain linkedinUrl industry categories employeesOnLinkedin size revenueRange foundedYear type about specialties lastSeenAt hq.countryCode hq.city hq.region tech.items keywords.list site.title site.description site.h1 corp.parent corp.ultimate.companyId corp.status workforce.topCountry workforce.distribution workforce.hqMismatch";

export async function solrUpsert(docs: Array<Record<string, unknown>>, commitWithinMs = 10_000) {
  if (docs.length === 0) return;
  await solrFetch(`/update?commitWithin=${commitWithinMs}&wt=json`, { method: "POST", body: JSON.stringify(docs), timeoutMs: 60_000 });
}
export async function solrDelete(ids: string[]) {
  if (ids.length === 0) return;
  await solrFetch(`/update?commitWithin=10000&wt=json`, { method: "POST", body: JSON.stringify({ delete: ids }) });
}
export async function solrDeleteAll() {
  await solrFetch(`/update?commit=true&wt=json`, { method: "POST", body: JSON.stringify({ delete: { query: "*:*" } }), timeoutMs: 120_000 });
}
export async function solrCommit() {
  await solrFetch(`/update?commit=true&wt=json`, { method: "POST", body: "{}", timeoutMs: 120_000 });
}
export async function solrCount(): Promise<number> {
  const j = await solrFetch(`/select?q=*:*&rows=0&wt=json`, { timeoutMs: 10_000 });
  return Number((j.response as { numFound?: number } | undefined)?.numFound) || 0;
}

// ---------- search ----------

// Values for the terms query parser (exact match on any listed value). "|" separates values: industry names
// contain commas and semicolons but never a pipe.
const terms = (field: string, values: string[]) => `{!terms f=${field} separator="|"}${values.map((v) => v.replace(/\|/g, " ")).join("|")}`;
const range = (field: string, min: number | null, max: number | null) => `${field}:[${min ?? "*"} TO ${max ?? "*"}]`;
// Free text for edismax: each term as a quoted phrase (so "B2B SaaS" stays together), OR-ed.
const phrase = (t: string) => `"${t.replace(/["\\]/g, " ").trim()}"`;

export function solrParams(c: HarvestCriteria, offset: number, limit: number): URLSearchParams {
  const p = new URLSearchParams();
  const fq: string[] = [];
  if (c.industries.length) fq.push(terms("industry_s", c.industries));
  if (c.countries.length) fq.push(terms("hq_country_s", c.countries));
  if (c.empMin !== null || c.empMax !== null) fq.push(range("emp_i", c.empMin, c.empMax));
  // Exclusive ends, like revenueOverlaps: a bucket that only touches the edge ("<$1M" for $1M+) is out.
  if (c.revMin !== null) fq.push(`rev_max_l:{${c.revMin} TO *]`);
  if (c.revMax !== null) fq.push(`rev_min_l:[* TO ${c.revMax}}`);
  if (c.tech.length) fq.push(terms("tech_lc_ss", c.tech.map((t) => t.toLowerCase())));
  // One company per website (several LinkedIn pages can share a domain); companies without a domain all stay.
  fq.push("{!collapse field=domain_s nullPolicy=expand sort='emp_i desc'}");
  for (const f of fq) p.append("fq", f);
  if (c.terms.length) {
    p.set("defType", "edismax");
    p.set("q", c.terms.map(phrase).join(" OR "));
    p.set("qf", "kw_txt_en^4 name_txt_en^3 spec_txt_en^2 site_txt_en^2 about_txt_en^0.5");
    p.set("pf", "kw_txt_en^6 site_txt_en^3");
    p.set("sort", "score desc, emp_i desc");
  } else {
    p.set("q", "*:*");
    p.set("sort", "emp_i desc, id asc");
  }
  p.set("start", String(offset));
  p.set("rows", String(limit));
  p.set("fl", "*,score");
  p.set("wt", "json");
  return p;
}

function hitFromDoc(d: Record<string, unknown>): HarvestHit {
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  const ss = (k: string) => (Array.isArray(d[k]) ? (d[k] as string[]) : []);
  return hitFrom({
    _id: d.id, name: s("name_s"), domain: s("domain_s"), linkedinUrl: s("linkedin_s"), industry: s("industry_s"),
    employeesOnLinkedin: typeof d.emp_i === "number" ? d.emp_i : null, size: s("size_s"), revenueRange: s("rev_s"),
    foundedYear: typeof d.founded_i === "number" ? d.founded_i : null, type: s("type_s"), categories: ss("categories_ss"),
    hq: { countryCode: s("hq_country_s"), city: s("hq_city_s") }, tech: { items: ss("tech_ss").map((name) => ({ name })) },
    keywords: { list: ss("keywords_ss") }, corp: { parent: { name: s("parent_s") } }, workforce: { topCountry: s("staff_top_s") },
  });
}

export async function searchSolr(c: HarvestCriteria, offset: number, limit: number): Promise<HarvestResult> {
  const t0 = Date.now();
  const j = await solrFetch(`/select`, { method: "POST", body: solrParams(c, offset, limit).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  const res = (j.response || {}) as { numFound?: number; docs?: Array<Record<string, unknown>> };
  return { engine: "solr", total: typeof res.numFound === "number" ? res.numFound : null, hits: (res.docs || []).map(hitFromDoc), tookMs: Date.now() - t0 };
}
