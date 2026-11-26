import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { normalizeDomain } from "@/lib/accounts-domain";
import { masterCompanies } from "@/lib/models/master-company";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { harvinSearchConfigured, harvinSuggest } from "@/lib/search/harvin-search";
import { escapeRegex } from "@/lib/search/harvest-criteria";

export const dynamic = "force-dynamic";

export type LookalikeHit = { name: string; domain: string; industry: string; country: string; employees: number | null; profile?: string; summary?: string };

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

type ProfileRow = Row & { about?: string; specialties?: string[]; keywords?: { list?: string[] } };

const clip = (t: string, n: number) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, "")}…`);

function profileOf(r: ProfileRow): { profile: string; summary: string } {
  const name = r.name || r.domain || "this company";
  const about = clip((r.about || "").replace(/\s+/g, " ").trim(), 700);
  const terms = Array.from(new Set([...(r.specialties || []), ...(r.keywords?.list || [])].map((x) => String(x || "").trim()).filter(Boolean))).slice(0, 15);
  const summary = [about, terms.length ? `Focus: ${terms.join(", ")}.` : ""].filter(Boolean).join(" ");
  const profile = [
    `Companies like ${name}${r.domain ? ` (${r.domain})` : ""}${r.industry ? `, in the ${r.industry} industry` : ""}.`,
    about ? `What ${name} does: ${about}` : "",
    terms.length ? `Its focus: ${terms.join(", ")}.` : "",
    `Score each company on how closely its business, customers and offering match ${name}. Companies that only share the broad industry but do something different score low.`,
  ].filter(Boolean).join(" ");
  return { profile, summary };
}

async function lookalikeProfile(domain: string, name: string): Promise<LookalikeHit | null> {
  const MC = await masterCompanies();
  const q = domain ? { domain } : { name };
  const rows = await MC.find(q).select(`${FIELDS} about specialties keywords.list`).sort({ employeesOnLinkedin: -1 }).limit(5).maxTimeMS(5_000).lean<ProfileRow[]>();
  const r = (name && rows.find((x) => x.name === name)) || rows.find((x) => x.industry) || rows[0];
  return r ? { ...hitOf(r), ...profileOf(r) } : null;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = sp.get("actor") || "";
  const q = (sp.get("q") || "").trim().slice(0, 200);
  const allowed = (await sdrIdentity(actor, { allowHead: true }).catch(() => null)) || (await actorRole(actor)) === "superadmin";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  if (!harvestDbConfigured()) return NextResponse.json({ error: "The company database isn't connected." }, { status: 503 });
  const pd = normalizeDomain(sp.get("profileDomain") || ""), pn = (sp.get("profileName") || "").trim().slice(0, 200);
  if (pd || pn) {
    const hit = await lookalikeProfile(pd, pn).catch(() => null);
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
