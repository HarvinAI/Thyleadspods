import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { normalizeDomain } from "@/lib/accounts-domain";
import { masterCompanies } from "@/lib/models/master-company";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { harvinSearchConfigured, harvinSuggest } from "@/lib/search/harvin-search";
import { escapeRegex } from "@/lib/search/harvest-criteria";

export const dynamic = "force-dynamic";

export type LookalikeHit = { name: string; domain: string; industry: string; country: string; employees: number | null };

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

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = sp.get("actor") || "";
  const q = (sp.get("q") || "").trim().slice(0, 200);
  const allowed = (await sdrIdentity(actor, { allowHead: true }).catch(() => null)) || (await actorRole(actor)) === "superadmin";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  if (q.length < 2) return NextResponse.json({ hits: [] });
  if (!harvestDbConfigured()) return NextResponse.json({ error: "The company database isn't connected." }, { status: 503 });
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
