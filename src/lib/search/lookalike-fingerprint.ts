import mongoose, { Schema } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { normalizeDomain } from "@/lib/accounts-domain";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { geminiReady, gemini } from "@/lib/enterprise/gemini";
import { isLlmLive, llm } from "@/lib/onboarding/llm";
import { SITE_CATEGORIES } from "@/lib/site-categories";
import { BUSINESS_MODELS, pageText, parseJson, pick, type PageSignals } from "@/lib/site-profile-core";

export type BuyerType = "B2B" | "B2C" | "B2B2C" | "Unknown";

export type Fingerprint = {
  domain: string; name: string; whatItDoes: string; category: string; subCategory: string;
  offerings: string[]; buyers: string[]; buyerType: BuyerType; businessModel: string; regions: string[];
  terms: string[]; avoid: string[]; industry: string; employees: number | null; country: string; tech: string[]; sizeGuess?: number | null;
  source: "website" | "extension" | "database" | "none";
};

export type FingerprintEdits = { offerings?: string[]; terms?: string[]; avoid?: string[]; buyers?: string[] };

const VERSION = 1;
const TTL_MS = 30 * 24 * 3600_000;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36";
const PAGE_HINT = /(about|company|who-we-are|product|solution|service|platform|feature|customer|industr|use-case|pricing|what-we-do)/i;

const FingerprintSchema = new Schema({
  domain: { type: String, required: true, unique: true },
  version: { type: Number, default: VERSION },
  fp: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true, collection: "lookalike_fingerprints" });

type FingerprintDoc = { domain: string; version: number; fp: Fingerprint; updatedAt: Date };
const FingerprintModel = (mongoose.models.LookalikeFingerprint as mongoose.Model<FingerprintDoc>) || mongoose.model<FingerprintDoc>("LookalikeFingerprint", FingerprintSchema);

type Record_ = { name?: string; domain?: string; industry?: string; about?: string; specialties?: string[]; keywords?: { list?: string[] }; employeesOnLinkedin?: number | null; hq?: { countryCode?: string }; tech?: { items?: Array<{ name?: string }> }; type?: string };

const list = (v: unknown, max: number, len = 60) => Array.from(new Set((Array.isArray(v) ? v : []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, len)).filter((x) => x.length > 1))).slice(0, max);

const squash = (t: string) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const LEGAL = /(privatelimited|pvtltd|limited|ltd|inc|llc|llp|gmbh|corp|corporation|technologies|technology|solutions|india|group|company|co)$/;

export function brandOf(domain: string): string {
  return squash(domain.split(".")[0]);
}

export function bestRecord<T extends { name?: string; type?: string; employeesOnLinkedin?: number | null }>(rows: T[], domain: string): T | null {
  const brand = brandOf(domain);
  const real = rows.filter((r) => !/self-employed/i.test(r.type || ""));
  const core = (n: string) => { let x = squash(n); for (let i = 0; i < 3; i++) x = x.replace(LEGAL, ""); return x; };
  const emp = (r: T) => (typeof r.employeesOnLinkedin === "number" ? r.employeesOnLinkedin : 0);
  const byEmp = (a: T, b: T) => emp(b) - emp(a);
  const exact = real.filter((r) => core(r.name || "") === brand || squash(r.name || "") === brand).sort(byEmp);
  if (exact.length) return exact[0];
  const prefix = real.filter((r) => squash(r.name || "").startsWith(brand) || (brand.length >= 4 && brand.startsWith(core(r.name || "")) && core(r.name || "").length >= 4)).sort(byEmp);
  if (prefix.length) return prefix[0];
  return null;
}

async function dbRecord(domain: string): Promise<Record_ | null> {
  if (!harvestDbConfigured()) return null;
  try {
    const MC = await masterCompanies();
    const rows = await MC.find({ domain }).select("name domain industry about specialties keywords.list employeesOnLinkedin hq.countryCode tech.items type")
      .sort({ employeesOnLinkedin: -1 }).limit(25).maxTimeMS(5_000).lean<Record_[]>();
    return bestRecord(rows, domain);
  } catch {
    return null;
  }
}

async function fetchPage(url: string, timeoutMs = 8_000): Promise<PageSignals & { finalUrl: string } | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok || !/html/i.test(r.headers.get("content-type") || "html")) return null;
    const html = (await r.text()).slice(0, 600_000);
    const meta: Record<string, string> = {};
    for (const m of html.matchAll(/<meta\s+[^>]*(?:name|property)=["']([^"']+)["'][^>]*content=["']([^"']*)["']/gi)) meta[m[1].toLowerCase()] = m[2];
    for (const m of html.matchAll(/<meta\s+[^>]*content=["']([^"']*)["'][^>]*(?:name|property)=["']([^"']+)["']/gi)) meta[m[2].toLowerCase()] ||= m[1];
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
    return { url, finalUrl: r.url || url, title, meta, html };
  } catch {
    return null;
  }
}

function innerLinks(page: { finalUrl: string; html?: string }, domain: string): string[] {
  const out: string[] = [];
  for (const m of (page.html || "").matchAll(/<a\s[^>]*href=["']([^"'#]+)["']/gi)) {
    let u: URL;
    try { u = new URL(m[1], page.finalUrl); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    if (normalizeDomain(u.hostname) !== domain) continue;
    const path = u.pathname.replace(/\/+$/, "");
    if (!path || path.split("/").length > 3 || !PAGE_HINT.test(path) || /(blog|news|career|job|login|signin|signup|privacy|terms|legal|cookie)/i.test(path)) continue;
    const clean = `${u.origin}${path}`;
    if (!out.includes(clean)) out.push(clean);
  }
  const rank = (u: string) => (/about|what-we-do|who-we-are/i.test(u) ? 0 : /product|solution|platform|service/i.test(u) ? 1 : /customer|industr|use-case/i.test(u) ? 2 : 3);
  return out.sort((a, b) => rank(a) - rank(b));
}

export async function readSite(domain: string): Promise<PageSignals[]> {
  let home: Awaited<ReturnType<typeof fetchPage>> = null;
  for (const url of [`https://${domain}/`, `https://www.${domain}/`]) {
    home = await fetchPage(url);
    if (home?.html) break;
  }
  if (!home?.html) return [];
  const picked: string[] = [];
  const kinds = new Set<number>();
  for (const u of innerLinks(home, domain)) {
    const k = /about|what-we-do|who-we-are/i.test(u) ? 0 : /product|solution|platform|service/i.test(u) ? 1 : /customer|industr|use-case/i.test(u) ? 2 : 3;
    if (kinds.has(k) && picked.length >= 2) continue;
    kinds.add(k); picked.push(u);
    if (picked.length >= 3) break;
  }
  const more = await Promise.all(picked.map((u) => fetchPage(u, 6_000)));
  return [home, ...more.filter((p): p is NonNullable<typeof p> => !!p?.html)];
}

const SYSTEM = `You build a precise "company fingerprint" used to find look-alike companies: businesses that do the same thing for the same kind of customer. Be specific and accurate; a wrong answer is worse than an empty one.

Use, in order of trust: the company's own website pages, its database record (LinkedIn data), then your own knowledge of the brand. Ignore cookie, login, captcha or error text. Describe what the company sells, never its website technology.

Return ONLY minified JSON with these keys:
- "name": proper company name.
- "whatItDoes": one plain sentence, at most 140 characters.
- "category": exactly one value from the CATEGORY LIST.
- "subCategory": 2-4 specific words for its main product or service (e.g. "Payroll Software", "Running Shoes", "Payment Gateway").
- "offerings": 3-8 specific products or services it sells, 1-4 words each, in the words a competitor's website would use (e.g. "payroll software", "expense management", "employee onboarding").
- "buyers": 1-5 kinds of customers it sells to (e.g. "mid-size companies", "HR teams", "online retailers", "young women").
- "buyerType": one of B2B | B2C | B2B2C | Unknown.
- "businessModel": exactly one of: ${BUSINESS_MODELS.join(" | ")}.
- "regions": 1-3 main markets (country names or "Global").
- "terms": 8-15 short search phrases (1-3 words) that would appear on the websites or LinkedIn pages of its direct competitors and close peers. Specific, not generic: never "solutions", "technology", "platform", "services", "company" alone.
- "approxEmployees": your best estimate of the company's total employee count as a number (use the database record only if it looks like the main company), or null if you have no idea.
- "avoid": 0-6 short phrases describing businesses that look similar on the surface but are NOT look-alikes (e.g. for a payroll SaaS: "payroll outsourcing agency", "staffing", "recruitment").`;

async function ask(system: string, user: string, maxTokens: number, model: string): Promise<Record<string, unknown> | null> {
  if (geminiReady()) {
    const r = await gemini({ system, user, search: false, json: true, maxTokens, model, timeoutMs: 40_000 });
    if (!r.error && r.text.includes("{")) {
      const j = parseJson(r.text);
      if (j) return j;
    }
    console.warn(`[lookalike] gemini ${model} failed: ${(r.error || "unparseable reply").slice(0, 200)}`);
  }
  if (!isLlmLive()) { console.warn("[lookalike] no fallback model available"); return null; }
  const out = await llm({ system, user, jsonOnly: true, maxTokens, mockOutput: "{}", model: "haiku", timeoutMs: 40_000 });
  if (out.error || !out.isLive) console.warn(`[lookalike] haiku fallback failed: ${String(out.error || "not live").slice(0, 200)}`);
  return out.error || !out.isLive ? null : parseJson(out.text);
}

export async function askJson(system: string, user: string, maxTokens = 3000): Promise<Record<string, unknown> | null> {
  return ask(system, user, maxTokens, "gemini-3.5-flash-lite");
}

function describePages(pages: PageSignals[]): string {
  return pages.slice(0, 4).map((p, i) => {
    const t = pageText(p);
    return [`PAGE ${i + 1}${p.url ? ` (${p.url})` : ""}`, `title: ${t.title || "(none)"}`, `description: ${t.description || "(none)"}`, `headings: ${t.headings.join(" | ") || "(none)"}`, `text: ${t.text.slice(0, i === 0 ? 2500 : 1800) || "(none)"}`].join("\n");
  }).join("\n\n");
}

export async function buildFingerprint(domainIn: string, opts: { pages?: PageSignals[]; fresh?: boolean } = {}): Promise<Fingerprint | null> {
  const domain = normalizeDomain(domainIn || "");
  if (!domain) return null;
  await connectDB();
  if (!opts.fresh && !opts.pages?.length) {
    const hit = await FingerprintModel.findOne({ domain }).lean<FingerprintDoc | null>();
    if (hit && hit.version === VERSION && Date.now() - new Date(hit.updatedAt).getTime() < TTL_MS && hit.fp?.terms?.length) return hit.fp;
  }
  const [record, sitePages] = await Promise.all([dbRecord(domain), opts.pages?.length ? Promise.resolve([] as PageSignals[]) : readSite(domain)]);
  const pages = opts.pages?.length ? [...opts.pages, ...sitePages] : sitePages;
  const recordText = record
    ? [`name: ${record.name || ""}`, record.industry && `LinkedIn industry: ${record.industry}`, typeof record.employeesOnLinkedin === "number" && `employees on LinkedIn: ${record.employeesOnLinkedin}`,
      record.hq?.countryCode && `HQ country: ${record.hq.countryCode}`, record.specialties?.length && `specialties: ${record.specialties.slice(0, 15).join(", ")}`,
      record.keywords?.list?.length && `keywords: ${record.keywords.list.slice(0, 15).join(", ")}`, record.about && `about: ${record.about.slice(0, 1500)}`].filter(Boolean).join("\n")
    : "not in the database";
  const user = `DOMAIN: ${domain}\n\nCOMPANY DATABASE RECORD:\n${recordText}\n\nWEBSITE:\n${pages.length ? describePages(pages) : "(could not be read)"}\n\nCATEGORY LIST: ${SITE_CATEGORIES.join(" | ")}`;
  const j = (pages.length || record) ? await ask(SYSTEM, user, 1500, "gemini-3.5-flash") : null;
  const tech = list((record?.tech?.items || []).map((t) => t.name), 30, 40);
  const base = { domain, industry: record?.industry || "", employees: typeof record?.employeesOnLinkedin === "number" ? record.employeesOnLinkedin : null, country: record?.hq?.countryCode || "", tech };
  if (!j) {
    if (!record) return null;
    const terms = list([...(record.specialties || []), ...(record.keywords?.list || [])], 12, 50);
    return { ...base, name: record.name || domain, whatItDoes: (record.about || "").slice(0, 140), category: "Unknown", subCategory: "", offerings: terms.slice(0, 6), buyers: [], buyerType: "Unknown", businessModel: "Unknown", regions: [], terms, avoid: [], source: "database" };
  }
  const bt = String(j.buyerType || "").toUpperCase();
  const fp: Fingerprint = {
    ...base,
    name: String(j.name || record?.name || domain).slice(0, 80),
    whatItDoes: String(j.whatItDoes || "").slice(0, 160),
    category: pick(j.category, SITE_CATEGORIES, "Unknown"),
    subCategory: String(j.subCategory || "").slice(0, 60),
    offerings: list(j.offerings, 8, 50),
    buyers: list(j.buyers, 5, 50),
    buyerType: bt === "B2B" || bt === "B2C" || bt === "B2B2C" ? bt : "Unknown",
    businessModel: pick(j.businessModel, BUSINESS_MODELS, "Unknown"),
    regions: list(j.regions, 3, 40),
    terms: list(j.terms, 15, 50).filter((t) => !/^(solutions?|technology|platform|services?|company|software|business)$/i.test(t)),
    avoid: list(j.avoid, 6, 50),
    sizeGuess: Number(j.approxEmployees) > 0 ? Math.round(Number(j.approxEmployees)) : null,
    source: opts.pages?.length ? "extension" : pages.length ? "website" : "database",
  };
  await FingerprintModel.updateOne({ domain }, { $set: { version: VERSION, fp } }, { upsert: true }).catch(() => undefined);
  return fp;
}

export function applyEdits(fp: Fingerprint, e: FingerprintEdits | null | undefined): Fingerprint {
  if (!e) return fp;
  return {
    ...fp,
    ...(Array.isArray(e.offerings) ? { offerings: list(e.offerings, 12, 50) } : {}),
    ...(Array.isArray(e.terms) ? { terms: list(e.terms, 20, 50) } : {}),
    ...(Array.isArray(e.avoid) ? { avoid: list(e.avoid, 12, 50) } : {}),
    ...(Array.isArray(e.buyers) ? { buyers: list(e.buyers, 8, 50) } : {}),
  };
}

export function editsIn(v: unknown): FingerprintEdits {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: FingerprintEdits = {};
  for (const k of ["offerings", "terms", "avoid", "buyers"] as const) if (Array.isArray(o[k])) out[k] = list(o[k], 20, 50);
  return out;
}
