import { parseRevenue } from "@/lib/search/harvest-criteria";
import { normName } from "@/lib/search/engine/text";
import type { IndexDoc } from "@/lib/search/engine/types";

type Src = {
  _id: unknown; name?: string; domain?: string; linkedinUrl?: string; industry?: string; categories?: string[] | null;
  employeesOnLinkedin?: number | null; foundedYear?: number | null; revenueRange?: string; type?: string; about?: string; specialties?: string[];
  lastSeenAt?: Date | string | null; updatedAt?: Date | string | null;
  hq?: { countryCode?: string; city?: string } | null;
  tech?: { items?: Array<{ name?: string }> | null } | null;
  keywords?: { list?: string[] | null } | null;
  site?: { title?: string; description?: string; ogDescription?: string; h1?: string[] | null; parked?: boolean } | null;
  corp?: { parent?: { companyId?: unknown; name?: string } | null; ultimate?: { companyId?: unknown } | null; childCount?: number | null } | null;
  workforce?: { distribution?: Array<{ country?: string; pct?: number }> | null } | null;
};

export const SOURCE_FIELDS = "name domain linkedinUrl industry categories employeesOnLinkedin foundedYear revenueRange type about specialties lastSeenAt updatedAt hq.countryCode hq.city tech.items.name keywords.list site.title site.description site.ogDescription site.h1 site.parked corp.parent.companyId corp.parent.name corp.ultimate.companyId corp.childCount workforce.distribution";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const time = (v: unknown) => { const t = v ? new Date(v as string).getTime() : 0; return Number.isFinite(t) ? t : 0; };

export function toIndexDoc(c: Src): IndexDoc {
  const oid = String(c._id);
  const rev = parseRevenue(c.revenueRange);
  const tech = Array.from(new Set((c.tech?.items || []).map((t) => str(t?.name)).filter(Boolean)));
  const keywords = (c.keywords?.list || []).map(str).filter(Boolean);
  const site = c.site?.parked ? null : c.site;
  const siteText = [site?.title, site?.description || site?.ogDescription, ...(site?.h1 || []).slice(0, 4)].map(str).filter(Boolean).join(" · ");
  const about = str(c.about).slice(0, 2000);
  const specialties = (c.specialties || []).map(str).filter(Boolean).join(" · ");
  const childCount = Math.max(0, Number(c.corp?.childCount) || 0);
  const parentOid = c.corp?.parent?.companyId ? String(c.corp.parent.companyId) : "";
  const familyOid = c.corp?.ultimate?.companyId ? String(c.corp.ultimate.companyId) : parentOid || oid;
  const industry = str(c.industry);
  const categories = (c.categories || []).map(str).filter(Boolean);
  const profile = [industry, categories.join(", "), keywords.slice(0, 20).join(", "), specialties, siteText, about.slice(0, 1200)].filter(Boolean).join(". ");
  return {
    oid,
    name: str(c.name),
    nameNorm: normName(str(c.name)),
    domain: str(c.domain).toLowerCase(),
    linkedinUrl: str(c.linkedinUrl),
    industry,
    categories,
    country: str(c.hq?.countryCode).toUpperCase(),
    city: str(c.hq?.city),
    staffCountries: (c.workforce?.distribution || []).filter((d) => d?.country && d.country !== "unknown" && (d.pct || 0) >= 10).map((d) => String(d.country).toUpperCase()),
    employees: typeof c.employeesOnLinkedin === "number" && c.employeesOnLinkedin >= 0 ? Math.round(c.employeesOnLinkedin) : -1,
    founded: typeof c.foundedYear === "number" ? Math.round(c.foundedYear) : 0,
    revMin: rev ? rev[0] : -1,
    revMax: rev ? (Number.isFinite(rev[1]) ? rev[1] : 1e15) : -1,
    type: str(c.type),
    tech,
    keywords,
    specialties,
    siteText,
    about,
    parentOid,
    parentName: str(c.corp?.parent?.name),
    familyOid,
    childCount,
    graphScore: Math.log10(1 + childCount) + (parentOid ? -0.3 : 0),
    profile,
    seenAt: time(c.lastSeenAt) || time(c.updatedAt),
  };
}
