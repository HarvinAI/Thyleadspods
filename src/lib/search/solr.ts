import { hitFrom, type HarvestHit, type HarvestResult } from "@/lib/search/harvest-mongo";
import { parseRevenue, type HarvestCriteria } from "@/lib/search/harvest-criteria";

// Apache Solr engine for harvest search (docs/SOLR-SEARCH-PLAN.md). A collection/core (SOLR_COLLECTION,
// default "companies") created from Solr's built-in _default configset: every field below uses one of its
// dynamic field types, so no schema has to be uploaded:
//   *_s string · *_ss strings · *_i int · *_l long · *_b boolean · *_dt date.
// Text fields use one type we add ourselves (ensureSolrSchema): *_txtm, English with only plural stemming.
// The built-in *_txt_en uses the Porter stemmer, which merges different words ("hospitality" and "hospital"
// both become "hospit"), so a search for hospitals returned hospitality companies.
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

// ---------- schema ----------

// Adds the text_en_min field type and the *_txtm dynamic field if the core doesn't have them yet. Idempotent;
// called before every full load.
export async function ensureSolrSchema() {
  const types = (await solrFetch(`/schema/fieldtypes?wt=json`)) as { fieldTypes?: Array<{ name: string }> };
  const dyn = (await solrFetch(`/schema/dynamicfields?wt=json`)) as { dynamicFields?: Array<{ name: string }> };
  const cmds: Record<string, unknown> = {};
  if (!(types.fieldTypes || []).some((t) => t.name === "text_en_min")) {
    cmds["add-field-type"] = {
      name: "text_en_min", class: "solr.TextField", positionIncrementGap: "100",
      analyzer: {
        tokenizer: { class: "solr.StandardTokenizerFactory" },
        filters: [{ class: "solr.EnglishPossessiveFilterFactory" }, { class: "solr.LowerCaseFilterFactory" }, { class: "solr.EnglishMinimalStemFilterFactory" }],
      },
    };
  }
  if (!(dyn.dynamicFields || []).some((f) => f.name === "*_txtm")) {
    cmds["add-dynamic-field"] = { name: "*_txtm", type: "text_en_min", indexed: true, stored: true, multiValued: false };
  }
  if (Object.keys(cmds).length) await solrFetch(`/schema?wt=json`, { method: "POST", body: JSON.stringify(cmds) });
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

// Top of the LinkedIn size band the company declared ("11-50" -> 50, "10001+" -> Infinity), null if unknown.
function bandTop(size: string | undefined): number | null {
  const m = String(size || "").replace(/,/g, "").match(/(\d+)\s*(\+|-\s*(\d+))?/);
  if (!m) return null;
  return m[2] === "+" ? Infinity : m[3] ? Number(m[3]) : Number(m[1]);
}

// Ranking size and a junk flag. LinkedIn "employees" are people who list the page on their profile, so
// placeholder pages people pick ("Self", "Pune", "Freelance worker", "ANY Company") declare "1-10" yet show
// thousands. The declared band caps the size used for ranking (3x its top), and a count over 10x the band, or
// a Self-Employed page, marks the company as junk (ranked far down, not hidden).
export function sizeSignals(emp: number | null | undefined, size: string | undefined, type: string | undefined): { eff: number | null; junk: boolean } {
  if (typeof emp !== "number") return { eff: null, junk: /self-employed/i.test(type || "") };
  const top = bandTop(size);
  const junk = /self-employed/i.test(type || "") || (top !== null && Number.isFinite(top) && emp > Math.max(50, top * 10));
  return { eff: top !== null && Number.isFinite(top) ? Math.min(emp, top * 3) : emp, junk };
}

export function toSolrDoc(c: Company): Record<string, unknown> {
  const rev = parseRevenue(c.revenueRange);
  const tech = (c.tech?.items || []).map((t) => (t.name || "").trim()).filter(Boolean);
  const doc: Record<string, unknown> = {
    id: String(c._id),
    name_s: c.name || "", name_txtm: c.name || "",
    domain_s: c.domain || "", linkedin_s: c.linkedinUrl || "",
    industry_s: c.industry || "", categories_ss: c.categories || [],
    // The LinkedIn industry and harvest category names as searchable text: "IT services" should find companies in
    // "IT Services and IT Consulting" even when their own texts never say "IT services". Country harvest labels
    // ("India (all companies)") aren't about what a company does, so they're left out.
    ind_txtm: [c.industry || "", ...(c.categories || []).filter((x) => !/\(all companies\)/i.test(x))].filter(Boolean).join(" · "),
    size_s: c.size || "", rev_s: c.revenueRange || "", type_s: c.type || "",
    hq_country_s: c.hq?.countryCode || "", hq_city_s: c.hq?.city || "", hq_region_s: c.hq?.region || "",
    tech_ss: tech, tech_lc_ss: tech.map((t) => t.toLowerCase()),
    tech_cat_ss: Array.from(new Set((c.tech?.items || []).map((t) => (t.category || "").trim()).filter(Boolean))),
    keywords_ss: c.keywords?.list || [], kw_txtm: (c.keywords?.list || []).join(" · "),
    spec_txtm: (c.specialties || []).join(" · "),
    site_txtm: [c.site?.title, c.site?.description, ...(c.site?.h1 || [])].filter(Boolean).join(" · "),
    about_txtm: (c.about || "").slice(0, 2000),
    parent_s: c.corp?.parent?.name || "", parent_id_s: c.corp?.parent?.companyId ? String(c.corp.parent.companyId) : "",
    ultimate_id_s: c.corp?.ultimate?.companyId ? String(c.corp.ultimate.companyId) : "", relation_s: c.corp?.parent?.relation || "", corp_status_s: c.corp?.status || "",
    staff_top_s: c.workforce?.topCountry || "",
    staff_ss: (c.workforce?.distribution || []).filter((d) => d.country && d.country !== "unknown" && (d.pct || 0) >= 10).map((d) => d.country as string),
  };
  // No domain -> no domain_s at all, so the one-per-domain collapse leaves these companies alone (an empty
  // string would collapse every domain-less company into one).
  if (!c.domain) delete doc.domain_s;
  if (typeof c.employeesOnLinkedin === "number") doc.emp_i = c.employeesOnLinkedin;
  const sz = sizeSignals(c.employeesOnLinkedin, c.size, c.type);
  if (sz.eff !== null) doc.emp_eff_i = sz.eff;
  doc.junk_b = sz.junk;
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
  const codes = (v?: string[]) => (v || []).filter((x) => /^[A-Z]{2}$/.test(x));
  if (codes(c.excludeCountries).length) fq.push(`-hq_country_s:(${codes(c.excludeCountries).join(" OR ")})`);
  if (codes(c.avoidStaffIn).length) fq.push(`-staff_ss:(${codes(c.avoidStaffIn).join(" OR ")})`);
  if (c.excludeJunk) fq.push("-junk_b:true");
  // Exclude words: only the fields that say what a company IS (not the about text, which mentions customers
  // and partners: a fintech's about may well say "banks").
  const ex = (c.excludeTerms || []).map(phrase).filter((x) => x !== '""');
  if (ex.length) fq.push(`-(${["ind_txtm", "name_txtm", "kw_txtm", "spec_txtm"].map((f) => `${f}:(${ex.join(" OR ")})`).join(" OR ")})`);
  // One company per website (several LinkedIn pages can share a domain); companies without a domain all stay.
  fq.push("{!collapse field=domain_s nullPolicy=expand sort='emp_eff_i desc'}");
  for (const f of fq) p.append("fq", f);
  if (c.terms.length) {
    p.set("defType", "edismax");
    p.set("q", c.terms.map(phrase).join(" OR "));
    p.set("qf", "kw_txtm^4 ind_txtm^3 name_txtm^3 spec_txtm^2 site_txtm^2 about_txtm^0.5");
    p.set("pf", "kw_txtm^6 ind_txtm^4 site_txtm^3");
    // Size boost (multiplies the text score): ×1 for no/1-9 employees up to ×~6 for 100k+, so among similar
    // matches bigger companies come first without a big name outranking a much better text match.
    // Uses the band-capped size, and junk pages (placeholder pages with inflated counts) get ×0.1.
    p.set("boost", "product(log(sum(def(emp_eff_i,0),10)),if(def(junk_b,false),0.1,1))");
    p.set("sort", "score desc, emp_eff_i desc");
    const bt = (c.boostTerms || []).map(phrase).filter((x) => x !== '""');
    if (bt.length) p.set("bq", `kw_txtm:(${bt.join(" OR ")})^2 spec_txtm:(${bt.join(" OR ")})^1.5 site_txtm:(${bt.join(" OR ")})^1.5 about_txtm:(${bt.join(" OR ")})`);
  } else {
    p.set("q", "*:*");
    // Biggest first by the band-capped size, real companies before junk pages.
    p.set("sort", "junk_b asc, emp_eff_i desc, id asc");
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

// ---------- example companies (for the AI ICP) ----------

export type ExampleCompany = {
  domain: string; name: string; industry: string; country: string; employees: number | null; size: string; revenue: string;
  keywords: string[]; specialties: string; site: string; about: string;
};
// Looks up companies by website domain (e.g. the user's best customers) and returns one profile per domain.
// A domain often has several LinkedIn pages (junk or employee-made pages); the real one is the non-junk page
// with the most employees. Domains not in the index are simply missing from the result.
export async function solrCompaniesByDomain(domains: string[]): Promise<ExampleCompany[]> {
  const list = Array.from(new Set(domains.map((d) => d.trim().toLowerCase()).filter(Boolean))).slice(0, 25);
  if (!list.length) return [];
  const q = `domain_s:(${list.map((d) => `"${d.replace(/["\\]/g, "")}"`).join(" OR ")})`;
  const params = new URLSearchParams({ q, rows: String(list.length * 30), sort: "junk_b asc, emp_eff_i desc, id asc", wt: "json",
    fl: "domain_s,name_s,industry_s,hq_country_s,emp_i,size_s,rev_s,keywords_ss,spec_txtm,site_txtm,about_txtm" });
  const j = await solrFetch(`/select`, { method: "POST", body: params.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeoutMs: 10_000 });
  const docs = ((j.response || {}) as { docs?: Array<Record<string, unknown>> }).docs || [];
  const s = (d: Record<string, unknown>, k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  const out = new Map<string, ExampleCompany>();
  for (const d of docs) {
    const domain = s(d, "domain_s");
    if (!domain || out.has(domain)) continue;
    out.set(domain, {
      domain, name: s(d, "name_s"), industry: s(d, "industry_s"), country: s(d, "hq_country_s"),
      employees: typeof d.emp_i === "number" ? d.emp_i : null, size: s(d, "size_s"), revenue: s(d, "rev_s"),
      keywords: (Array.isArray(d.keywords_ss) ? (d.keywords_ss as string[]) : []).slice(0, 20),
      specialties: s(d, "spec_txtm").slice(0, 300), site: s(d, "site_txtm").slice(0, 300), about: s(d, "about_txtm").slice(0, 600),
    });
  }
  return list.map((d) => out.get(d)).filter((c): c is ExampleCompany => !!c);
}
