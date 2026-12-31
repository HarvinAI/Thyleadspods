import { createHash } from "crypto";
import mongoose, { Schema } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { normalizeDomain } from "@/lib/accounts-domain";
import { geoExclude, hqElsewhere, leaveOut, locationFilters, solrConfigured, solrFetch, staffAvoid } from "@/lib/search/solr";
import { countryCode } from "@/lib/enterprise/countries";
import { loadExclusions } from "@/lib/enterprise/exclusions";
import { hasUnlimitedLookalikes } from "@/lib/enterprise/unlimited-lookalike";
import { applyEdits, askJson, bestRecord, buildFingerprint, type Fingerprint, type FingerprintEdits } from "@/lib/search/lookalike-fingerprint";

export type LookalikeSeed = { domain: string; name?: string; terms?: string[]; edits?: FingerprintEdits; removed?: string[] };
export type LookalikeCompany = {
  name: string; domain: string; industry: string; country: string; employees: number | null; linkedin: string;
  match?: number; reason?: string; verdict?: "yes" | "partly" | "unchecked";
};
export type LookalikeOptions = { offset?: number; limit?: number; countries?: string[]; places?: Array<{ cc: string; label?: string; cities: string[] }>; staffIn?: string[]; staffMinPct?: number; avoidStaffIn?: string[]; avoidStaffMinPct?: number; excludeCountries?: string[]; excludePlaces?: Array<{ cc: string; label?: string; cities: string[] }>; sizeMin?: number | null; sizeMax?: number | null; companyId?: string; fingerprint?: Fingerprint | null };

const TEXT_FIELDS = "kw_txtm,spec_txtm,ind_txtm,site_txtm,about_txtm";
const FL = "id,name_s,domain_s,industry_s,hq_country_s,emp_i,emp_eff_i,linkedin_s,tech_lc_ss,kw_txtm,spec_txtm,site_txtm,about_txtm,ind_txtm";
const AI_CHECK_LIMIT = 1000;
const AI_CHUNK = 25;
const AI_PARALLEL = 6;
const POOL_TTL_MS = 24 * 3600_000;
const quote = (t: string) => `"${String(t).replace(/["\\]/g, " ").trim()}"`;

type Doc = Record<string, unknown>;
const s = (d: Doc, k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");

type Candidate = {
  name: string; domain: string; industry: string; country: string; employees: number | null; linkedin: string;
  about: string; score: number; hits: string[];
};
type Accepted = { domain: string; match: number; reason: string; verdict: "yes" | "partly" | "unchecked" };

const PoolSchema = new Schema({
  key: { type: String, required: true, unique: true },
  candidates: { type: Schema.Types.Mixed, default: [] },
  accepted: { type: Schema.Types.Mixed, default: [] },
  cursor: { type: Number, default: 0 },
  rejected: { type: [String], default: [] },
  total: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now, expires: POOL_TTL_MS / 1000 },
}, { collection: "lookalike_pools", minimize: false });

type PoolDoc = { key: string; candidates: Candidate[]; accepted: Accepted[]; cursor: number; total: number; rejected: string[] };
const Pool = (mongoose.models.LookalikePool as mongoose.Model<PoolDoc>) || mongoose.model<PoolDoc>("LookalikePool", PoolSchema);

function bandLow(size: string): number {
  const m = String(size || "").replace(/,/g, "").match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

async function select(params: URLSearchParams, timeoutMs = 20_000): Promise<{ docs: Doc[]; total: number }> {
  params.set("wt", "json");
  const j = await solrFetch("/select", { method: "POST", body: params.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeoutMs });
  const res = (j.response || {}) as { numFound?: number; docs?: Doc[] };
  return { docs: res.docs || [], total: Number(res.numFound) || 0 };
}

async function seedDoc(seed: { domain: string; name?: string }): Promise<{ id: string; size: number } | null> {
  const p = new URLSearchParams({ q: `domain_s:${quote(seed.domain)}`, rows: "25", fl: "id,name_s,emp_eff_i,emp_i,size_s,type_s", sort: "emp_eff_i desc" });
  p.append("fq", "-junk_b:true");
  const { docs } = await select(p, 8_000);
  if (!docs.length) return null;
  const rows = docs.map((d) => ({ d, name: s(d, "name_s"), type: s(d, "type_s"), employeesOnLinkedin: typeof d.emp_eff_i === "number" ? d.emp_eff_i : null }));
  const named = bestRecord(rows, seed.domain)?.d;
  if (!named) return null;
  const emp = typeof named.emp_eff_i === "number" ? named.emp_eff_i : 0;
  return { id: String(named.id), size: Math.max(emp, bandLow(s(named, "size_s"))) };
}

export const norm = (t: string) => ` ${String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim()} `;
const STOP = new Set(["and", "for", "the", "with", "from", "into", "your", "our", "of", "to", "in", "on", "a", "an", "&"]);
const stem = (w: string) => w.replace(/(ies)$/, "y").replace(/(es|s)$/, "");

export function phraseHit(text: string, phrase: string): number {
  const p = norm(phrase);
  if (p.trim().length < 3) return 0;
  if (text.includes(p)) return 1;
  const words = p.trim().split(" ").filter((w) => w.length > 2 && !STOP.has(w));
  if (!words.length) return 0;
  const found = words.filter((w) => text.includes(` ${stem(w)}`)).length;
  if (words.length === 1) return found ? 0.6 : 0;
  return found === words.length ? 0.8 : found / words.length >= 0.5 ? 0.4 : 0;
}

export function ruleScore(fp: Fingerprint, c: { text: string; industry: string; country: string; employees: number | null; tech: string[] }): { score: number; hits: string[] } {
  const hits: string[] = [];
  const offer = Array.from(new Set([...fp.offerings, ...fp.terms].map((x) => x.toLowerCase())));
  let offerSum = 0;
  for (const o of offer) { const h = phraseHit(c.text, o); if (h > 0) { offerSum += h; if (h >= 0.8 && hits.length < 4) hits.push(o); } }
  const offerPts = offer.length ? Math.min(1, offerSum / Math.min(offer.length, 5)) * 40 : 0;
  let catPts = 0;
  if (fp.industry && c.industry && fp.industry.toLowerCase() === c.industry.toLowerCase()) catPts += 10;
  if (fp.subCategory) catPts += phraseHit(c.text, fp.subCategory) * 10;
  let buyerPts = 0;
  for (const b of fp.buyers.slice(0, 5)) buyerPts += phraseHit(c.text, b) * 3;
  buyerPts = Math.min(9, buyerPts);
  const b2b = /\b(businesses|enterprises?|b2b|teams|companies|organi[sz]ations|merchants|brands|retailers|sme|smb)\b/.test(c.text);
  const b2c = /\b(shop now|consumers?|families|kids|women|men|shoppers|order online|delivered to your|for you)\b/.test(c.text);
  if (fp.buyerType === "B2B" && b2b) buyerPts += 6;
  else if (fp.buyerType === "B2C" && b2c) buyerPts += 6;
  else if (fp.buyerType === "B2B2C" && (b2b || b2c)) buyerPts += 4;
  let sizePts = 0;
  const seedSize = fp.sizeGuess || fp.employees;
  if (seedSize && c.employees) sizePts = Math.max(0, 1 - Math.abs(Math.log10(Math.max(1, c.employees) / Math.max(1, seedSize))) / 1.5) * 10;
  else sizePts = 4;
  let techPts = 0;
  if (fp.tech.length && c.tech.length) {
    const mine = new Set(fp.tech.map((t) => t.toLowerCase()));
    techPts = Math.min(1, c.tech.filter((t) => mine.has(t)).length / Math.min(5, mine.size)) * 10;
  }
  const regionCodes = new Set([fp.country, ...fp.regions.map((r) => countryCode(r))].filter(Boolean));
  const global = fp.regions.some((r) => /global/i.test(r));
  const regionPts = c.country && regionCodes.has(c.country) ? 5 : global ? 3 : 0;
  let penalty = 0;
  for (const a of fp.avoid) if (phraseHit(c.text, a) >= 0.8) penalty += 12;
  const score = Math.round(Math.max(0, Math.min(100, offerPts + catPts + buyerPts + sizePts + techPts + regionPts - Math.min(30, penalty))));
  return { score, hits };
}

function poolKey(fp: Fingerprint, opts: LookalikeOptions, removed: string[], all: boolean): string {
  const raw = JSON.stringify({ v: all ? 2 : 1, c: opts.companyId || "", d: fp.domain, o: fp.offerings, t: fp.terms, a: fp.avoid, b: fp.buyers, cc: opts.countries || [], ...(opts.countries?.length || opts.places?.length ? { hq: 2 } : {}), ...(opts.avoidStaffIn?.length ? { xs: opts.avoidStaffIn, ...(opts.avoidStaffMinPct && opts.avoidStaffMinPct > 10 ? { xsp: opts.avoidStaffMinPct } : {}) } : {}), ...(opts.places?.length ? { pl: opts.places.map((x) => `${x.cc}:${x.cities.length}:${x.cities[0]}`) } : {}), ...(opts.staffIn?.length ? { si: opts.staffIn, ...(opts.staffMinPct && opts.staffMinPct > 10 ? { sp: opts.staffMinPct } : {}), and: 2 } : {}), ...(opts.excludeCountries?.length || opts.excludePlaces?.length ? { xc: opts.excludeCountries || [], xp: (opts.excludePlaces || []).map((x) => `${x.cc}:${x.cities.length}:${x.cities[0]}`) } : {}), lo: opts.sizeMin ?? null, hi: opts.sizeMax ?? null, r: [...removed].sort() });
  return createHash("sha1").update(raw).digest("hex");
}

async function gatherCandidates(fp: Fingerprint, opts: LookalikeOptions, removed: string[], all: boolean): Promise<{ list: Candidate[]; total: number; rejected: string[] }> {
  const doc = await seedDoc({ domain: fp.domain, name: fp.name }).catch(() => null);
  const wait = all ? 90_000 : undefined;
  const base = fp.sizeGuess || doc?.size || 0;
  const lo = opts.sizeMin ?? (base ? Math.max(5, Math.floor(base / 25)) : null);
  const hi = opts.sizeMax ?? (base ? base * 25 + 100 : null);
  const countries = (opts.countries || []).filter((c) => /^[A-Z]{2}$/.test(c));
  const elsewhere = await hqElsewhere(countries, opts.places);
  const filters = (p: URLSearchParams) => {
    leaveOut(p, elsewhere);
    p.append("fq", "-junk_b:true");
    p.append("fq", `-domain_s:${quote(fp.domain)}`);
    if (lo !== null || hi !== null) p.append("fq", `emp_eff_i:[${lo ?? "*"} TO ${hi ?? "*"}]`);
    for (const x of locationFilters(p, countries, opts.places || [], opts.staffIn || [], opts.staffMinPct)) p.append("fq", x);
    for (const x of geoExclude(opts.excludeCountries, opts.excludePlaces)) p.append("fq", x);
    if (staffAvoid(opts.avoidStaffIn || [], opts.avoidStaffMinPct)) p.append("fq", staffAvoid(opts.avoidStaffIn || [], opts.avoidStaffMinPct));
    p.append("fq", "{!collapse field=domain_s nullPolicy=ignore sort='emp_eff_i desc'}");
    p.set("fl", FL);
    return p;
  };
  const phrases = Array.from(new Set([...fp.offerings, ...fp.terms, fp.subCategory].map((x) => String(x || "").trim()).filter((x) => x.length > 2))).slice(0, 24);
  const queries: Array<Promise<{ docs: Doc[]; total: number }>> = [];
  if (doc) {
    const p = new URLSearchParams({ q: `{!mlt qf=${TEXT_FIELDS} mintf=1 mindf=5 maxqt=40}${doc.id}`, rows: all ? "4000" : "800" });
    queries.push(select(filters(p), wait).catch(() => ({ docs: [], total: 0 })));
  }
  if (phrases.length) {
    const p = new URLSearchParams({ defType: "edismax", q: phrases.map((t, i) => (i < 3 ? `${quote(t)}^2` : quote(t))).join(" OR "), qf: "kw_txtm^4 spec_txtm^3 site_txtm^2 about_txtm ind_txtm", pf: "kw_txtm^3 spec_txtm^2 site_txtm^2 about_txtm", rows: all ? "6000" : "1200" });
    queries.push(select(filters(p), wait).catch(() => ({ docs: [], total: 0 })));
  }
  if (fp.industry || fp.subCategory) {
    const parts = [fp.industry ? `industry_s:${quote(fp.industry)}^2` : "", fp.subCategory ? `site_txtm:(${quote(fp.subCategory)}) about_txtm:(${quote(fp.subCategory)})` : ""].filter(Boolean).join(" OR ");
    const p = new URLSearchParams({ q: parts, rows: all ? "3000" : "600" });
    queries.push(select(filters(p), wait).catch(() => ({ docs: [], total: 0 })));
  }
  const results = await Promise.all(queries);
  const seen = new Map<string, Candidate>();
  const drop = new Set(removed.map((d) => normalizeDomain(d)).filter(Boolean));
  const excl = opts.companyId ? await loadExclusions(opts.companyId).catch(() => null) : null;
  const rejected = new Map<string, string>();
  for (const r of results) {
    r.docs.forEach((d, i) => {
      const domain = s(d, "domain_s");
      if (!domain) return;
      if (drop.has(domain)) {
        if (!rejected.has(domain) && rejected.size < 15) rejected.set(domain, `${s(d, "name_s")} (${domain}): ${[s(d, "industry_s"), s(d, "site_txtm") || s(d, "about_txtm")].filter(Boolean).join(" · ").replace(/\s+/g, " ").slice(0, 160)}`);
        return;
      }
      const prev = seen.get(domain);
      const bonus = Math.max(0, 6 - i / 100);
      if (prev) { prev.score += 2; return; }
      const name = s(d, "name_s");
      if (excl && excl.reasonFor({ domain, name, industry: s(d, "industry_s"), country: s(d, "hq_country_s"), employees: typeof d.emp_i === "number" ? d.emp_i : undefined })) return;
      const text = norm([s(d, "kw_txtm"), s(d, "spec_txtm"), s(d, "site_txtm"), s(d, "about_txtm"), s(d, "ind_txtm")].join(" "));
      const employees = typeof d.emp_i === "number" ? d.emp_i : null;
      const tech = Array.isArray(d.tech_lc_ss) ? (d.tech_lc_ss as string[]) : [];
      const rs = ruleScore(fp, { text, industry: s(d, "industry_s"), country: s(d, "hq_country_s"), employees, tech });
      const about = [s(d, "site_txtm"), s(d, "about_txtm")].filter(Boolean).join(" · ").replace(/\s+/g, " ").slice(0, 320);
      const spec = s(d, "spec_txtm").slice(0, 160);
      seen.set(domain, {
        name, domain, industry: s(d, "industry_s"), country: s(d, "hq_country_s"), employees, linkedin: s(d, "linkedin_s"),
        about: [about, spec && `Specialties: ${spec}`].filter(Boolean).join(" · "), score: rs.score + bonus, hits: rs.hits,
      });
    });
  }
  const list = [...seen.values()].sort((a, b) => b.score - a.score);
  for (const c of list) c.score = Math.min(100, Math.round(c.score));
  return { list, total: list.length, rejected: [...rejected.values()] };
}

const CHECK_SYSTEM = `You check whether candidate companies are true look-alikes of a seed company: they sell the same kind of product or service to the same kind of customer. Sharing only a broad industry is NOT enough. A supplier, customer, reseller, agency or investor of the seed is NOT a look-alike. Judge from the candidate's own description; if it is too vague to tell, answer "partly" with a low match.

Return ONLY JSON: {"results":[{"domain":"...","verdict":"yes|partly|no","match":0-100,"reason":"..."}]} with one entry per candidate. "reason" is at most 90 characters and says what the candidate does that matches (or does not), e.g. "Also sells payroll and HR software to mid-size companies".`;

function seedBrief(fp: Fingerprint): string {
  return [
    `name: ${fp.name} (${fp.domain})`, fp.whatItDoes && `what it does: ${fp.whatItDoes}`, fp.subCategory && `main offering: ${fp.subCategory}`,
    fp.offerings.length && `offerings: ${fp.offerings.join(", ")}`, fp.buyers.length && `sells to: ${fp.buyers.join(", ")} (${fp.buyerType})`,
    fp.businessModel !== "Unknown" && `business model: ${fp.businessModel}`, fp.avoid.length && `NOT look-alikes: ${fp.avoid.join(", ")}`,
  ].filter(Boolean).join("\n");
}

async function aiCheck(fp: Fingerprint, list: Candidate[], rejected: string[] = []): Promise<Map<string, { verdict: "yes" | "partly" | "no"; match: number; reason: string }>> {
  const out = new Map<string, { verdict: "yes" | "partly" | "no"; match: number; reason: string }>();
  const parts: Candidate[][] = [];
  for (let i = 0; i < list.length; i += AI_CHUNK) parts.push(list.slice(i, i + AI_CHUNK));
  const brief = [seedBrief(fp), rejected.length ? `The user rejected these as NOT look-alikes; answer "no" for companies like them:\n${rejected.join("\n")}` : ""].filter(Boolean).join("\n\n");
  const failed: Candidate[][] = [];
  const run = async (part: Candidate[], retry: boolean) => {
      const user = `SEED COMPANY:\n${brief}\n\nCANDIDATES:\n${JSON.stringify(part.map((c) => ({ domain: c.domain, name: c.name, industry: c.industry, about: c.about })))}`;
      const j = await askJson(CHECK_SYSTEM, user, 3000).catch(() => null);
      const rows = Array.isArray(j?.results) ? (j!.results as Array<Record<string, unknown>>) : [];
      if (!rows.length) { if (!retry) failed.push(part); else console.warn(`[lookalike] AI check failed twice for ${part.length} candidates of ${fp.domain}`); return; }
      for (const r of rows) {
        const d = normalizeDomain(String(r.domain || ""));
        if (!d) continue;
        const v = String(r.verdict || "").toLowerCase();
        out.set(d, { verdict: v === "yes" ? "yes" : v === "no" ? "no" : "partly", match: Math.max(0, Math.min(100, Number(r.match) || 0)), reason: String(r.reason || "").slice(0, 120) });
      }
  };
  for (let i = 0; i < parts.length; i += AI_PARALLEL) await Promise.all(parts.slice(i, i + AI_PARALLEL).map((part) => run(part, false)));
  for (const part of failed) await run(part, true);
  return out;
}

const ruleReason = (c: Candidate) => (c.hits.length ? `Matches ${c.hits.slice(0, 3).join(", ")}` : c.industry ? `Same space: ${c.industry}` : "");

async function extendAccepted(fp: Fingerprint, pool: PoolDoc, want: number, checkAll = false): Promise<Accepted[]> {
  const unsaved: Accepted[] = [];
  while (pool.accepted.length + unsaved.length < want && pool.cursor < pool.candidates.length) {
    const need = want - pool.accepted.length - unsaved.length;
    const checking = checkAll || pool.accepted.length < AI_CHECK_LIMIT;
    const take = checking ? Math.min(pool.candidates.length - pool.cursor, Math.max(AI_CHUNK, Math.ceil(need * 1.5 / AI_CHUNK) * AI_CHUNK)) : need;
    const slice = pool.candidates.slice(pool.cursor, pool.cursor + take);
    pool.cursor += slice.length;
    if (!checking) {
      for (const c of slice) pool.accepted.push({ domain: c.domain, match: c.score, reason: ruleReason(c), verdict: "unchecked" });
      continue;
    }
    const verdicts = await aiCheck(fp, slice, pool.rejected || []);
    const batch: Accepted[] = [];
    for (const c of slice) {
      const v = verdicts.get(c.domain);
      if (!v) { unsaved.push({ domain: c.domain, match: Math.round(c.score * 0.8), reason: ruleReason(c), verdict: "unchecked" }); continue; }
      if (v.verdict === "no" || (v.verdict === "partly" && v.match < 40)) continue;
      batch.push({ domain: c.domain, match: Math.round(0.4 * c.score + 0.6 * v.match), reason: v.reason || ruleReason(c), verdict: v.verdict });
    }
    batch.sort((a, b) => b.match - a.match);
    pool.accepted.push(...batch);
    if (verdicts.size === 0) { pool.cursor -= slice.length; break; }
  }
  unsaved.sort((a, b) => b.match - a.match);
  return unsaved;
}

export async function fingerprintForSeed(seed: LookalikeSeed): Promise<Fingerprint | null> {
  const fp = await buildFingerprint(seed.domain).catch(() => null);
  if (!fp) {
    const terms = (seed.terms || []).map((t) => t.trim()).filter((t) => t.length > 2);
    if (!terms.length) return null;
    return applyEdits({ domain: normalizeDomain(seed.domain), name: seed.name || seed.domain, whatItDoes: "", category: "Unknown", subCategory: terms[0], offerings: terms.slice(0, 6), buyers: [], buyerType: "Unknown", businessModel: "Unknown", regions: [], terms, avoid: [], industry: "", employees: null, country: "", tech: [], source: "none" }, seed.edits);
  }
  return applyEdits(fp, seed.edits);
}

export async function findLookalikes(seedIn: LookalikeSeed, opts: LookalikeOptions = {}): Promise<{ companies: LookalikeCompany[]; total: number; via: "similar" | "terms" | "none"; fingerprint: Fingerprint | null }> {
  const none = { companies: [], total: 0, via: "none" as const, fingerprint: null };
  if (!solrConfigured()) return none;
  const seed = { ...seedIn, domain: normalizeDomain(seedIn.domain || "") };
  if (!seed.domain) return none;
  const fp = opts.fingerprint ? applyEdits(opts.fingerprint, seed.edits) : await fingerprintForSeed(seed);
  if (!fp) return none;
  const removed = (seed.removed || []).map((d) => normalizeDomain(d)).filter(Boolean);
  await connectDB();
  const all = await hasUnlimitedLookalikes(opts.companyId);
  const key = poolKey(fp, opts, removed, all);
  let pool = await Pool.findOne({ key }).lean<PoolDoc | null>();
  if (pool && pool.accepted.some((x, i) => x.verdict === "unchecked" && (all || i < AI_CHECK_LIMIT))) pool = { ...pool, accepted: [], cursor: 0 };
  if (!pool) {
    const g = await gatherCandidates(fp, opts, removed, all);
    pool = { key, candidates: g.list, accepted: [], cursor: 0, total: g.total, rejected: g.rejected };
  }
  const offset = Math.max(0, opts.offset || 0);
  const limit = Math.min(1000, Math.max(1, opts.limit || 25));
  const before = pool.accepted.length;
  const unsaved = await extendAccepted(fp, pool, offset + limit, all);
  if (pool.accepted.length !== before || pool.cursor === 0) {
    await Pool.updateOne({ key }, { $set: { candidates: pool.candidates, accepted: pool.accepted, cursor: pool.cursor, total: pool.total, rejected: pool.rejected || [] }, $setOnInsert: { createdAt: new Date() } }, { upsert: true }).catch(() => undefined);
  }
  const byDomain = new Map(pool.candidates.map((c) => [c.domain, c]));
  const page = [...pool.accepted, ...unsaved].slice(offset, offset + limit);
  const left = pool.candidates.length - pool.cursor;
  const passRate = pool.cursor ? pool.accepted.length / pool.cursor : 0.6;
  return {
    via: "similar",
    fingerprint: fp,
    total: pool.accepted.length + Math.round(left * passRate),
    companies: page.map((a) => {
      const c = byDomain.get(a.domain);
      return { name: c?.name || a.domain, domain: a.domain, industry: c?.industry || "", country: c?.country || "", employees: c?.employees ?? null, linkedin: c?.linkedin || "", match: a.match, reason: a.reason, verdict: a.verdict };
    }),
  };
}

export async function suggestCompanies(q: string, limit = 8): Promise<LookalikeCompany[]> {
  if (!solrConfigured()) return [];
  const words = q.toLowerCase().replace(/[^a-z0-9\s&.-]/g, " ").split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, "")).filter(Boolean).slice(0, 5);
  if (!words.length) return [];
  const p = new URLSearchParams({ q: `name_txtm:(${words.map((w, i) => (i === words.length - 1 ? `${w}*` : w)).join(" AND ")})`, sort: "emp_eff_i desc", rows: String(limit), fl: FL });
  p.append("fq", "-junk_b:true");
  p.append("fq", "{!collapse field=domain_s nullPolicy=expand sort='emp_eff_i desc'}");
  const { docs } = await select(p, 5_000);
  return docs.map((d) => ({
    name: s(d, "name_s"), domain: s(d, "domain_s"), industry: s(d, "industry_s"), country: s(d, "hq_country_s"),
    employees: typeof d.emp_i === "number" ? d.emp_i : null, linkedin: s(d, "linkedin_s"),
  }));
}
