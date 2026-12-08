import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { normalizeDomain } from "@/lib/accounts-domain";
import { masterCompanies } from "@/lib/models/master-company";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { harvinSearchConfigured, harvinSuggest } from "@/lib/search/harvin-search";
import { escapeRegex } from "@/lib/search/harvest-criteria";
import { findLookalikes, suggestCompanies, type LookalikeCompany } from "@/lib/search/lookalike";
import { applyEdits, buildFingerprint, editsIn, type BuyerType, type Fingerprint, type FingerprintEdits } from "@/lib/search/lookalike-fingerprint";
import { solrConfigured } from "@/lib/search/solr";

export const dynamic = "force-dynamic";

export type LookalikeHit = {
  name: string; domain: string; industry: string; country: string; employees: number | null; profile?: string; summary?: string;
  knownFor?: string; businessModel?: string; category?: string; subCategory?: string; terms?: string[]; similar?: LookalikeCompany[]; similarTotal?: number;
  offerings?: string[]; buyers?: string[]; buyerType?: BuyerType; avoid?: string[]; source?: string; edits?: FingerprintEdits; removed?: string[];
};

type Row = { name?: string; domain?: string; industry?: string; employeesOnLinkedin?: number | null; hq?: { countryCode?: string } };

const hitOf = (r: Row): LookalikeHit => ({
  name: r.name || "", domain: r.domain || "", industry: r.industry || "", country: r.hq?.countryCode || "",
  employees: typeof r.employeesOnLinkedin === "number" ? r.employeesOnLinkedin : null,
});

const FIELDS = "name domain industry employeesOnLinkedin hq.countryCode";
const looksLikeDomain = (q: string) => /^(https?:\/\/)?[^\s/]+\.[a-z]{2,}(\/.*)?$/i.test(q.trim());

async function byDomain(domain: string): Promise<LookalikeHit[]> {
  const MC = await masterCompanies();
  const rows = await MC.find({ domain }).select(FIELDS).sort({ employeesOnLinkedin: -1 }).limit(5).maxTimeMS(5_000).lean<Row[]>();
  return rows.map(hitOf);
}

async function byName(q: string): Promise<LookalikeHit[]> {
  const fromSolr = await suggestCompanies(q, 8).catch(() => []);
  if (fromSolr.length) return fromSolr.map((h) => ({ name: h.name, domain: h.domain, industry: h.industry, country: h.country, employees: h.employees }));
  if (harvinSearchConfigured()) {
    const r = await harvinSuggest(q, "suggest", 8).catch(() => null);
    const hits = Array.isArray(r?.hits) ? (r!.hits as Array<Record<string, unknown>>) : [];
    if (hits.length) {
      return hits.map((h) => ({
        name: String(h.name || ""), domain: String(h.domain || ""), industry: String(h.industry || ""), country: String(h.country || ""),
        employees: typeof h.employees === "number" ? h.employees : null,
      }));
    }
  }
  const MC = await masterCompanies();
  const cased = q.trim().replace(/^./, (c) => c.toUpperCase());
  const rows = await MC.find({ name: { $regex: `^${escapeRegex(cased)}` } }).select(FIELDS).limit(40).maxTimeMS(5_000).lean<Row[]>();
  return rows.map(hitOf).sort((a, b) => (b.employees || 0) - (a.employees || 0)).slice(0, 8);
}

const clip = (t: string, n: number) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, "")}…`);

function profileOf(fp: Fingerprint): { profile: string; summary: string } {
  const name = fp.name || fp.domain;
  const known = (v: string) => (v && v !== "Unknown" ? v : "");
  const summary = [fp.whatItDoes, fp.offerings.length ? `Offers: ${fp.offerings.join(", ")}.` : "", fp.buyers.length ? `Sells to: ${fp.buyers.join(", ")}.` : ""].filter(Boolean).join(" ");
  const profile = [
    `Companies like ${name} (${fp.domain})${fp.industry ? `, in the ${fp.industry} industry` : ""}.`,
    fp.whatItDoes ? `${name}: ${clip(fp.whatItDoes, 200)}` : "",
    known(fp.subCategory) ? `Main offering: ${fp.subCategory}${known(fp.category) ? ` (${fp.category})` : ""}.` : "",
    fp.offerings.length ? `Products and services: ${fp.offerings.join(", ")}.` : "",
    fp.buyers.length ? `Sells to: ${fp.buyers.join(", ")}${fp.buyerType !== "Unknown" ? ` (${fp.buyerType})` : ""}.` : "",
    known(fp.businessModel) ? `Business model: ${fp.businessModel}.` : "",
    fp.avoid.length ? `Not a match: ${fp.avoid.join(", ")}.` : "",
    `Score each company on how closely its offering and customers match ${name}. Companies that only share the broad industry but do something different score low.`,
  ].filter(Boolean).join(" ");
  return { profile, summary };
}

async function companyIdOf(actor: string): Promise<string> {
  const id = await sdrIdentity(actor, { allowHead: true }).catch(() => null);
  return id?.companyId || "";
}

async function lookalikeProfile(actor: string, domain: string, name: string, edits: FingerprintEdits = {}, removed: string[] = []): Promise<LookalikeHit | null> {
  let seedDomain = domain;
  if (!seedDomain && name) seedDomain = (await byName(name).catch(() => []))[0]?.domain || "";
  if (!seedDomain) return null;
  const base = await buildFingerprint(seedDomain).catch(() => null);
  if (!base) return null;
  const fp = applyEdits(base, edits);
  const found = await findLookalikes({ domain: seedDomain, name: fp.name, edits, removed }, { limit: 12, companyId: await companyIdOf(actor), fingerprint: base }).catch(() => null);
  const similar = found?.companies || [];
  let industry = fp.industry;
  if (!industry && similar.length) {
    const tally = new Map<string, number>();
    for (const c of similar) if (c.industry) tally.set(c.industry, (tally.get(c.industry) || 0) + 1);
    industry = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  }
  const known = (v: string | undefined) => (v && v !== "Unknown" ? v : undefined);
  return {
    name: fp.name || seedDomain, domain: seedDomain, industry, country: fp.country, employees: fp.employees,
    ...profileOf({ ...fp, industry }),
    knownFor: known(fp.whatItDoes), businessModel: known(fp.businessModel), category: known(fp.category), subCategory: known(fp.subCategory),
    terms: fp.terms, offerings: fp.offerings, buyers: fp.buyers, buyerType: fp.buyerType, avoid: fp.avoid, source: fp.source,
    edits, removed, similar, similarTotal: found?.total || 0,
  };
}

async function allowedActor(actor: string): Promise<boolean> {
  return !!(await sdrIdentity(actor, { allowHead: true }).catch(() => null)) || (await actorRole(actor)) === "superadmin";
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { actor?: string; domain?: string; edits?: unknown; removed?: unknown };
  const actor = String(body.actor || "");
  if (!(await allowedActor(actor))) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  if (!solrConfigured()) return NextResponse.json({ error: "The company database isn't connected." }, { status: 503 });
  const domain = normalizeDomain(String(body.domain || ""));
  if (!domain) return NextResponse.json({ error: "Pick a company first." }, { status: 400 });
  const removed = Array.isArray(body.removed) ? body.removed.map((d) => normalizeDomain(String(d || ""))).filter(Boolean).slice(0, 500) : [];
  const hit = await lookalikeProfile(actor, domain, "", editsIn(body.edits), removed).catch(() => null);
  return hit ? NextResponse.json({ hit }) : NextResponse.json({ error: "Couldn't read that company." }, { status: 404 });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = sp.get("actor") || "";
  const q = (sp.get("q") || "").trim().slice(0, 200);
  if (!(await allowedActor(actor))) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  if (!harvestDbConfigured()) return NextResponse.json({ error: "The company database isn't connected." }, { status: 503 });
  const pd = normalizeDomain(sp.get("profileDomain") || ""), pn = (sp.get("profileName") || "").trim().slice(0, 200);
  if (pd || pn) {
    const hit = await lookalikeProfile(actor, pd, pn).catch(() => null);
    return hit ? NextResponse.json({ hit }) : NextResponse.json({ error: "Couldn't read that company." }, { status: 404 });
  }
  if (q.length < 2) return NextResponse.json({ hits: [] });
  try {
    let hits: LookalikeHit[] = [];
    if (looksLikeDomain(q)) {
      const domain = normalizeDomain(q);
      hits = await byDomain(domain);
      if (!hits.some((h) => h.industry)) {
        const brand = domain.split(".")[0];
        if (brand.length >= 2) hits = [...hits, ...(await byName(brand)).filter((h) => h.industry)];
      }
    } else hits = await byName(q);
    hits.sort((a, b) => Number(!!b.industry) - Number(!!a.industry));
    const seen = new Set<string>();
    hits = hits.filter((h) => {
      const k = h.domain || h.name.toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return NextResponse.json({ hits });
  } catch {
    return NextResponse.json({ error: "Couldn't look up that company. Try again." }, { status: 502 });
  }
}
