import { normalizeDomain } from "@/lib/accounts-domain";
import { solrConfigured, solrFetch } from "@/lib/search/solr";
import { siteProfile } from "@/lib/site-profile";
import type { SiteFacts } from "@/lib/site-profile-core";

export type LookalikeSeed = { domain: string; name?: string; terms?: string[] };
export type LookalikeCompany = { name: string; domain: string; industry: string; country: string; employees: number | null; linkedin: string };
export type LookalikeOptions = { offset?: number; limit?: number; countries?: string[]; sizeMin?: number | null; sizeMax?: number | null };

const TEXT_FIELDS = "kw_txtm,spec_txtm,ind_txtm,site_txtm,about_txtm";
const FL = "name_s,domain_s,industry_s,hq_country_s,emp_i,linkedin_s";
const quote = (t: string) => `"${String(t).replace(/["\\]/g, " ").trim()}"`;

type Doc = Record<string, unknown>;
const s = (d: Doc, k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");

function bandLow(size: string): number {
  const m = String(size || "").replace(/,/g, "").match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

async function select(params: URLSearchParams, timeoutMs = 15_000): Promise<{ docs: Doc[]; total: number }> {
  params.set("wt", "json");
  const j = await solrFetch("/select", { method: "POST", body: params.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, timeoutMs });
  const res = (j.response || {}) as { numFound?: number; docs?: Doc[] };
  return { docs: res.docs || [], total: Number(res.numFound) || 0 };
}

async function seedDoc(seed: LookalikeSeed): Promise<{ id: string; size: number; exact: boolean } | null> {
  const p = new URLSearchParams({ q: `domain_s:${quote(seed.domain)}`, rows: "10", fl: "id,name_s,emp_eff_i,size_s", sort: "emp_eff_i desc" });
  p.append("fq", "-junk_b:true");
  const { docs } = await select(p, 8_000);
  if (!docs.length) return null;
  const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  const wanted = [squash(seed.name || ""), squash(seed.domain.split(".")[0])].filter((x) => x.length >= 3);
  const related = (d: Doc) => { const n = squash(s(d, "name_s")); return !!n && wanted.some((w) => n.startsWith(w) || w.startsWith(n)); };
  const exact = docs.find((d) => wanted[0] && squash(s(d, "name_s")) === wanted[0]);
  const named = exact || docs.find(related);
  if (!named) return null;
  const emp = typeof named.emp_eff_i === "number" ? named.emp_eff_i : 0;
  const band = bandLow(s(named, "size_s"));
  const ownPage = !!exact || (emp > 0 && emp >= band / 2);
  return { id: String(named.id), size: Math.max(emp, band), exact: ownPage };
}

export async function findLookalikes(seedIn: LookalikeSeed, opts: LookalikeOptions = {}): Promise<{ companies: LookalikeCompany[]; total: number; via: "similar" | "terms" | "none" }> {
  if (!solrConfigured()) return { companies: [], total: 0, via: "none" };
  const seed = { ...seedIn, domain: normalizeDomain(seedIn.domain || "") };
  if (!seed.domain) return { companies: [], total: 0, via: "none" };
  const doc = await seedDoc(seed);
  const terms = (seed.terms || []).map((t) => t.trim()).filter((t) => t.length > 2).slice(0, 8);
  if (!doc && !terms.length) return { companies: [], total: 0, via: "none" };

  const p = new URLSearchParams();
  const similar = !!doc && (doc.exact || !terms.length);
  if (similar) {
    p.set("q", `{!mlt qf=${TEXT_FIELDS} mintf=1 mindf=5 maxqt=40}${doc!.id}`);
  } else {
    p.set("defType", "edismax");
    p.set("q", terms.map((t, i) => (i === 0 ? `${quote(t)}^2` : quote(t))).join(" OR "));
    p.set("qf", "kw_txtm^4 spec_txtm^3 ind_txtm^2 site_txtm^2 about_txtm");
  }
  const base = doc?.size || 0;
  const lo = opts.sizeMin ?? (base ? Math.max(5, Math.floor(base / 25)) : null);
  const hi = opts.sizeMax ?? (base ? base * 25 + 100 : null);
  p.append("fq", "-junk_b:true");
  p.append("fq", `-domain_s:${quote(seed.domain)}`);
  if (lo !== null || hi !== null) p.append("fq", `emp_eff_i:[${lo ?? "*"} TO ${hi ?? "*"}]`);
  const countries = (opts.countries || []).filter((c) => /^[A-Z]{2}$/.test(c));
  if (countries.length) p.append("fq", `hq_country_s:(${countries.join(" OR ")})`);
  p.append("fq", "{!collapse field=domain_s nullPolicy=ignore sort='emp_eff_i desc'}");
  p.set("start", String(Math.max(0, opts.offset || 0)));
  p.set("rows", String(Math.min(1000, Math.max(1, opts.limit || 25))));
  p.set("fl", FL);
  const { docs, total } = await select(p);
  return {
    via: similar ? "similar" : "terms",
    total,
    companies: docs.map((d) => ({
      name: s(d, "name_s"), domain: s(d, "domain_s"), industry: s(d, "industry_s"), country: s(d, "hq_country_s"),
      employees: typeof d.emp_i === "number" ? d.emp_i : null, linkedin: s(d, "linkedin_s"),
    })).filter((c) => c.domain),
  };
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36";

async function homepage(domain: string): Promise<{ url: string; title: string; meta: Record<string, string>; html: string }> {
  for (const url of [`https://${domain}/`, `https://www.${domain}/`]) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8_000) });
      if (!r.ok) continue;
      const html = (await r.text()).slice(0, 600_000);
      const meta: Record<string, string> = {};
      for (const m of html.matchAll(/<meta\s+[^>]*(?:name|property)=["']([^"']+)["'][^>]*content=["']([^"']*)["']/gi)) meta[m[1].toLowerCase()] = m[2];
      for (const m of html.matchAll(/<meta\s+[^>]*content=["']([^"']*)["'][^>]*(?:name|property)=["']([^"']+)["']/gi)) meta[m[2].toLowerCase()] ||= m[1];
      const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
      return { url, title, meta, html };
    } catch {
      continue;
    }
  }
  return { url: `https://${domain}/`, title: "", meta: {}, html: "" };
}

export async function understandCompany(domain: string): Promise<SiteFacts | null> {
  const d = normalizeDomain(domain);
  if (!d) return null;
  const page = await homepage(d);
  const r = await siteProfile(d, page, {}).catch(() => null);
  return r?.live ? r.facts : null;
}

export function lookalikeTerms(f: SiteFacts | null): string[] {
  const sub = f && f.subCategory !== "Unknown" ? f.subCategory.trim() : "";
  if (!sub) return [];
  const parts = sub.split(/\s*(?:&|,|\/|\band\b)\s*/i).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 2);
  return Array.from(new Set([sub, ...parts]));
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
