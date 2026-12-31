import { hitFrom, type HarvestHit, type HarvestResult } from "@/lib/search/harvest-mongo";
import { parseRevenue, type HarvestCriteria } from "@/lib/search/harvest-criteria";
import { STAFF_PCT_FLOOR } from "@/lib/enterprise/data-building-rules";
import { elsewhereFor } from "@/lib/search/main-hq";


export const solrConfigured = () => !!(process.env.SOLR_URL || "").trim();
const base = () => `${(process.env.SOLR_URL || "").trim().replace(/\/+$/, "")}/${encodeURIComponent((process.env.SOLR_COLLECTION || "companies").trim())}`;
function headers(json = true): Record<string, string> {
  const h: Record<string, string> = json ? { "Content-Type": "application/json" } : {};
  const u = process.env.SOLR_USER || "";
  if (u) h.Authorization = `Basic ${Buffer.from(`${u}:${process.env.SOLR_PASSWORD || ""}`).toString("base64")}`;
  return h;
}

export async function solrFetch(path: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 20_000);
  try {
    const r = await fetch(`${base()}${path}`, { ...init, signal: ctrl.signal, cache: "no-store", headers: { ...headers(init.method === "POST"), ...(init.headers as Record<string, string> || {}) } });
    const text = await r.text();
    let json: Record<string, unknown> | null = null;
    try { json = JSON.parse(text); } catch { json = {}; }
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

const BIG = 9_000_000_000_000_000;

function bandTop(size: string | undefined): number | null {
  const m = String(size || "").replace(/,/g, "").match(/(\d+)\s*(\+|-\s*(\d+))?/);
  if (!m) return null;
  return m[2] === "+" ? Infinity : m[3] ? Number(m[3]) : Number(m[1]);
}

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
  // Share of staff per country (whole percent, rounded down), for countries with at least 10%: staff_pct_IN_i = 87.
  for (const d of c.workforce?.distribution || []) {
    if (d.country && /^[A-Z]{2}$/.test(d.country) && (d.pct || 0) >= 10) doc[`staff_pct_${d.country}_i`] = Math.floor(d.pct || 0);
  }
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


export type DomainFacts = { revenue: string; staff: string[]; staffPct?: Record<string, number>; hq: string; city: string; linkedin?: string; industry?: string; employees?: number };
export async function solrFactsByDomain(domains: string[]): Promise<Map<string, DomainFacts>> {
  const out = new Map<string, DomainFacts>();
  const list = Array.from(new Set(domains.map((d) => String(d || "").trim().toLowerCase()).filter(Boolean)));
  for (let i = 0; i < list.length; i += 400) {
    const part = list.slice(i, i + 400);
    const p = new URLSearchParams({ q: "*:*", fl: "domain_s,rev_s,staff_ss,staff_pct_*,hq_country_s,hq_city_s,linkedin_s,industry_s,emp_i", rows: String(part.length), wt: "json" });
    p.append("fq", terms("domain_s", part));
    p.append("fq", "{!collapse field=domain_s nullPolicy=ignore sort='rev_min_l desc, emp_i desc'}");
    const j = await solrFetch(`/select`, { method: "POST", body: p.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeoutMs: 15_000 });
    for (const d of ((j.response as { docs?: Array<Record<string, unknown> & { domain_s?: string; rev_s?: string; staff_ss?: string[]; hq_country_s?: string; hq_city_s?: string }> } | undefined)?.docs || [])) {
      const dom = String(d.domain_s || "").toLowerCase();
      if (!dom) continue;
      const cur = out.get(dom) || { revenue: "", staff: [], hq: "", city: "" };
      if (!cur.revenue && d.rev_s) cur.revenue = String(d.rev_s).trim();
      if (!cur.staff.length && d.staff_ss?.length) {
        cur.staff = d.staff_ss.map(String);
        const pct: Record<string, number> = {};
        for (const [k, v] of Object.entries(d)) { const m = k.match(/^staff_pct_([A-Z]{2})_i$/); if (m && typeof v === "number") pct[m[1]] = v; }
        if (Object.keys(pct).length) cur.staffPct = pct;
      }
      if (!cur.hq && d.hq_country_s) { cur.hq = String(d.hq_country_s); cur.city = String(d.hq_city_s || ""); }
      if (!cur.linkedin && typeof d.linkedin_s === "string" && d.linkedin_s.trim()) cur.linkedin = d.linkedin_s.trim();
      if (!cur.industry && typeof d.industry_s === "string" && d.industry_s.trim()) cur.industry = d.industry_s.trim();
      if (!cur.employees && typeof d.emp_i === "number" && d.emp_i > 0) cur.employees = d.emp_i;
      out.set(dom, cur);
    }
  }
  return out;
}

export function geoFilter(p: URLSearchParams, countries: string[], places: Array<{ cc: string; cities: string[] }>): string {
  const cc = countries.filter((x) => /^[A-Z]{2}$/.test(x));
  const pl = places.filter((x) => /^[A-Z]{2}$/.test(x.cc) && x.cities.length);
  if (pl.length === 0) return cc.length ? terms("hq_country_s", cc) : "";
  const should: string[] = [];
  if (cc.length) { p.set("geo_c", terms("hq_country_s", cc)); should.push("should=$geo_c"); }
  pl.forEach((x, i) => {
    p.set(`geo_${i}_c`, `hq_country_s:${x.cc}`);
    p.set(`geo_${i}_t`, terms("hq_city_s", x.cities));
    p.set(`geo_${i}`, `{!bool must=$geo_${i}_c must=$geo_${i}_t}`);
    should.push(`should=$geo_${i}`);
  });
  return `{!bool ${should.join(" ")}}`;
}

export function geoExclude(countries: string[] = [], places: Array<{ cc: string; cities: string[] }> = []): string[] {
  const out: string[] = [];
  const cc = countries.filter((x) => /^[A-Z]{2}$/.test(x));
  if (cc.length) out.push(`-hq_country_s:(${cc.join(" OR ")})`);
  for (const p of places) {
    if (!/^[A-Z]{2}$/.test(p.cc) || !p.cities.length) continue;
    out.push(`-(+hq_country_s:${p.cc} +hq_city_s:(${p.cities.map((c) => `"${c.replace(/["\\]/g, " ")}"`).join(" OR ")}))`);
  }
  return out;
}

export const hqElsewhere = (countries: string[] = [], places: Array<{ cc: string }> = []) => elsewhereFor(countries, places, async (p, timeoutMs) => {
  const j = await solrFetch(`/select`, { method: "POST", body: p.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeoutMs });
  return (j.response as { docs?: Array<Record<string, unknown>> } | undefined)?.docs || [];
});

export function leaveOut(p: URLSearchParams, domains: string[]) {
  if (!domains.length) return;
  p.set("everyDoc", "*:*");
  p.set("elsewhere", terms("domain_s", domains));
  p.append("fq", "{!bool filter=$everyDoc must_not=$elsewhere}");
}

export const staffFilter = (codes: string[], minPct = STAFF_PCT_FLOOR) => {
  const cc = codes.filter((x) => /^[A-Z]{2}$/.test(x));
  if (!cc.length) return "";
  const c = cc.join(" OR ");
  const known = minPct <= STAFF_PCT_FLOOR ? `staff_ss:(${c})` : cc.map((x) => `staff_pct_${x}_i:[${Math.round(minPct)} TO *]`).join(" OR ");
  return `${known} OR (hq_country_s:(${c}) AND -staff_ss:[* TO *])`;
};
export function locationFilters(p: URLSearchParams, countries: string[], places: Array<{ cc: string; cities: string[] }>, staffIn: string[], minPct?: number): string[] {
  return [geoFilter(p, countries, places), staffFilter(staffIn, minPct)].filter(Boolean);
}
export const staffAvoid = (codes: string[], minPct = STAFF_PCT_FLOOR) => {
  const cc = codes.filter((x) => /^[A-Z]{2}$/.test(x));
  if (!cc.length) return "";
  const c = cc.join(" OR ");
  const noData = `-(hq_country_s:(${c}) AND -staff_ss:[* TO *])`;
  if (minPct <= STAFF_PCT_FLOOR) return `*:* -staff_ss:(${c}) ${noData}`;
  const share = cc.map((x) => `staff_pct_${x}_i:[${Math.round(minPct)} TO *] OR (staff_ss:${x} AND -staff_pct_${x}_i:[* TO *])`).join(" OR ");
  return `*:* -(${share}) ${noData}`;
};
export const staffAvoided = (codes: string[], f: Pick<DomainFacts, "staff" | "staffPct" | "hq"> | undefined, minPct = STAFF_PCT_FLOOR) =>
  !!codes.length && !!f && (f.staff.length
    ? codes.some((x) => f.staff.includes(x) && (minPct <= STAFF_PCT_FLOOR || f.staffPct?.[x] === undefined || f.staffPct[x] >= minPct))
    : codes.includes(f.hq));
export const staffMatches = (codes: string[], f: Pick<DomainFacts, "staff" | "staffPct" | "hq"> | undefined, minPct = STAFF_PCT_FLOOR) =>
  !codes.length || (!!f && !f.staff.length && codes.includes(f.hq)) || (!!f && codes.some((x) => (minPct <= STAFF_PCT_FLOOR ? f.staff.includes(x) : (f.staffPct?.[x] ?? 0) >= minPct)));

const terms = (field: string, values: string[]) => `{!terms f=${field} separator="|"}${values.map((v) => v.replace(/\|/g, " ")).join("|")}`;
const range = (field: string, min: number | null, max: number | null) => `${field}:[${min ?? "*"} TO ${max ?? "*"}]`;
const phrase = (t: string) => `"${t.replace(/["\\]/g, " ").trim()}"`;

const HIT_FIELDS = "id,name_s,domain_s,linkedin_s,industry_s,emp_i,size_s,rev_s,founded_i,type_s,categories_ss,hq_country_s,hq_city_s,tech_ss,keywords_ss,parent_s,staff_top_s,about_txtm,spec_txtm,site_txtm,score";

export function solrParams(c: HarvestCriteria, offset: number, limit: number, legacy = false): URLSearchParams {
  const p = new URLSearchParams();
  const tx = (f: string) => (legacy ? f.replace(/_txtm$/, "_txt_en") : f);
  const EMP = legacy ? "emp_i" : "emp_eff_i";
  const textFields = (fs: string[]) => fs.filter((f) => !(legacy && f.startsWith("ind_"))).map((f) => { const [n, b] = f.split("^"); return b ? `${tx(n)}^${b}` : tx(n); }).join(" ");
  const fq: string[] = [];
  if (c.industries.length) fq.push(terms("industry_s", c.industries));
  fq.push(...locationFilters(p, c.countries, c.places || [], c.staffIn || [], c.staffMinPct));
  if (c.empMin !== null || c.empMax !== null) fq.push(range("emp_i", c.empMin, c.empMax));
  if (c.revMin !== null) fq.push(`rev_max_l:{${c.revMin} TO *]`);
  if (c.revMax !== null) fq.push(`rev_min_l:[* TO ${c.revMax}}`);
  if (c.tech.length) fq.push(terms("tech_lc_ss", c.tech.map((t) => t.toLowerCase())));
  const codes = (v?: string[]) => (v || []).filter((x) => /^[A-Z]{2}$/.test(x));
  fq.push(...geoExclude(c.excludeCountries, c.excludePlaces));
  if (staffAvoid(c.avoidStaffIn || [], c.avoidStaffMinPct)) fq.push(staffAvoid(c.avoidStaffIn || [], c.avoidStaffMinPct));
  if (c.excludeJunk) fq.push("-junk_b:true");
  if (c.nameQuery) {
    const words = c.nameQuery.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 6);
    const host = c.nameQuery.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].replace(/[^a-z0-9.-]/g, "");
    const byName = words.map((w, i) => (i === words.length - 1 ? `(${w} OR ${w}*)` : w)).join(" AND ");
    const parts = [byName ? `${tx("name_txtm")}:(${byName})` : "", host ? `domain_s:${host.replace(/-/g, "\\-")}*` : ""].filter(Boolean);
    fq.push(parts.length ? parts.join(" OR ") : "-*:*");
  }
  if (c.onlyDomains) fq.push(c.onlyDomains.length ? terms("domain_s", c.onlyDomains) : "-*:*");
  if (c.skipDomains?.length) { p.set("skipAll", "*:*"); p.set("skipDomains", terms("domain_s", c.skipDomains)); fq.push("{!bool filter=$skipAll must_not=$skipDomains}"); }
  const ex = (c.excludeTerms || []).map(phrase).filter((x) => x !== '""');
  if (ex.length) fq.push(`-(${textFields(["ind_txtm", "name_txtm", "kw_txtm", "spec_txtm"]).split(" ").map((f) => `${f}:(${ex.join(" OR ")})`).join(" OR ")})`);
  if (!c.keepDuplicates) fq.push(`{!collapse field=domain_s nullPolicy=expand sort='${EMP} desc'}`);
  for (const f of fq) p.append("fq", f);
  if (c.terms.length) {
    p.set("defType", "edismax");
    p.set("q", c.terms.map(phrase).join(" OR "));
    p.set("qf", textFields(["kw_txtm^4", "ind_txtm^3", "name_txtm^3", "spec_txtm^2", "site_txtm^2", "about_txtm^0.5"]));
    p.set("pf", textFields(["kw_txtm^6", "ind_txtm^4", "site_txtm^3"]));
    p.set("boost", `product(log(sum(def(${EMP},0),10)),if(def(junk_b,false),0.1,1))`);
    p.set("sort", `score desc, ${EMP} desc`);
    const bt = (c.boostTerms || []).map(phrase).filter((x) => x !== '""');
    if (bt.length) p.set("bq", `${tx("kw_txtm")}:(${bt.join(" OR ")})^2 ${tx("spec_txtm")}:(${bt.join(" OR ")})^1.5 ${tx("site_txtm")}:(${bt.join(" OR ")})^1.5 ${tx("about_txtm")}:(${bt.join(" OR ")})`);
  } else {
    p.set("q", "*:*");
    p.set("sort", `junk_b asc, ${EMP} desc, id asc`);
  }
  p.set("start", String(offset));
  p.set("rows", String(limit));
  p.set("fl", HIT_FIELDS);
  p.set("wt", "json");
  return p;
}

function hitFromDoc(d: Record<string, unknown>): HarvestHit {
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  const ss = (k: string) => (Array.isArray(d[k]) ? (d[k] as string[]) : []);
  const hit = hitFrom({
    _id: d.id, name: s("name_s"), domain: s("domain_s"), linkedinUrl: s("linkedin_s"), industry: s("industry_s"),
    employeesOnLinkedin: typeof d.emp_i === "number" ? d.emp_i : null, size: s("size_s"), revenueRange: s("rev_s"),
    foundedYear: typeof d.founded_i === "number" ? d.founded_i : null, type: s("type_s"), categories: ss("categories_ss"),
    hq: { countryCode: s("hq_country_s"), city: s("hq_city_s") }, tech: { items: ss("tech_ss").map((name) => ({ name })) },
    keywords: { list: ss("keywords_ss") }, corp: { parent: { name: s("parent_s") } }, workforce: { topCountry: s("staff_top_s") },
  });
  return { ...hit, about: (s("about_txtm") || s("site_txtm")).slice(0, 1200), specialties: s("spec_txtm").split(" · ").filter(Boolean).slice(0, 12) };
}

let indexMode: { at: number; legacy: boolean } | null = null;
export const resetIndexMode = () => { indexMode = null; };
async function legacyIndex(): Promise<boolean> {
  if (indexMode && Date.now() - indexMode.at < 300_000) return indexMode.legacy;
  let legacy = false;
  await ensureSolrSchema().catch(() => undefined);
  try {
    const all = await solrFetch(`/select?q=*:*&rows=0&wt=json`, { timeoutMs: 10_000 });
    const fresh = await solrFetch(`/select?q=junk_b:[* TO *]&rows=0&wt=json`, { timeoutMs: 10_000 });
    const n = (j: Record<string, unknown>) => Number((j.response as { numFound?: number } | undefined)?.numFound) || 0;
    legacy = n(all) > 0 && n(fresh) === 0;
  } catch {
    legacy = false;
  }
  indexMode = { at: Date.now(), legacy };
  return legacy;
}

export async function searchSolr(c: HarvestCriteria, offset: number, limit: number): Promise<HarvestResult> {
  const t0 = Date.now();
  const [legacy, elsewhere] = await Promise.all([legacyIndex(), hqElsewhere(c.countries, c.places)]);
  const p = solrParams(c, offset, limit, legacy);
  leaveOut(p, elsewhere);
  const j = await solrFetch(`/select`, { method: "POST", body: p.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  const res = (j.response || {}) as { numFound?: number; docs?: Array<Record<string, unknown>> };
  return { engine: "solr", total: typeof res.numFound === "number" ? res.numFound : null, hits: (res.docs || []).map(hitFromDoc), tookMs: Date.now() - t0 };
}


export async function solrKnownDomains(domains: string[]): Promise<Set<string>> {
  const p = new URLSearchParams({ q: "*:*", fl: "domain_s", rows: String(domains.length), wt: "json" });
  p.append("fq", terms("domain_s", domains));
  p.append("fq", "{!collapse field=domain_s nullPolicy=ignore sort='emp_eff_i desc'}");
  const j = await solrFetch(`/select`, { method: "POST", body: p.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeoutMs: 10_000 });
  return new Set(((j.response as { docs?: Array<{ domain_s: string }> } | undefined)?.docs || []).map((d) => d.domain_s));
}

export async function solrMatchingDomains(c: HarvestCriteria, domains: string[]): Promise<string[]> {
  if (!domains.length) return [];
  const [legacy, elsewhere] = await Promise.all([legacyIndex(), hqElsewhere(c.countries, c.places)]);
  const p = solrParams({ ...c, onlyDomains: domains }, 0, domains.length, legacy);
  leaveOut(p, elsewhere);
  p.set("fl", "domain_s");
  const j = await solrFetch(`/select`, { method: "POST", body: p.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeoutMs: 20_000 });
  return ((j.response as { docs?: Array<{ domain_s?: string }> } | undefined)?.docs || []).map((d) => d.domain_s || "").filter(Boolean);
}

export async function solrIdsByDomain(domains: string[]): Promise<string[]> {
  const p = new URLSearchParams({ q: "*:*", fl: "id", rows: String(domains.length), wt: "json" });
  p.append("fq", terms("domain_s", domains));
  p.append("fq", "{!collapse field=domain_s nullPolicy=ignore sort='emp_eff_i desc'}");
  const j = await solrFetch(`/select`, { method: "POST", body: p.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeoutMs: 5_000 });
  return ((j.response as { docs?: Array<{ id: string }> } | undefined)?.docs || []).map((d) => d.id);
}

export type ExampleCompany = {
  domain: string; name: string; industry: string; country: string; employees: number | null; size: string; revenue: string;
  keywords: string[]; specialties: string; site: string; about: string;
};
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
