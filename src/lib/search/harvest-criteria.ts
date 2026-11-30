import { countryCode } from "@/lib/enterprise/countries";
import { isAny } from "@/lib/enterprise/data-building-rules";

// Turns the Data Building "Target companies" form (IcpDraft) into search criteria over the harvest DB
// (master_companies). Shared by both engines (lib/search/harvest-mongo.ts and lib/search/solr.ts).
// Criteria the harvest data can't answer (MAU, store count, funding stage, business model) are reported back
// as `ignored`, so the page can say so instead of silently pretending to filter.

export type IcpLike = {
  name?: string; industries?: string[]; locations?: string[];
  sizeMin?: number | null; sizeMax?: number | null; revenueMin?: number | null; revenueMax?: number | null;
  mauMin?: number | null; mauMax?: number | null; storesMin?: number | null; storesMax?: number | null;
  technologies?: string[]; businessModel?: string; fundingStages?: string[]; categories?: string[]; criteria?: string[];
};

export type HarvestCriteria = {
  industries: string[]; // exact LinkedIn industries (empty = any)
  countries: string[]; // ISO-2 HQ countries (empty = any)
  empMin: number | null; empMax: number | null; // LinkedIn employee count
  revMin: number | null; revMax: number | null; // USD
  tech: string[]; // technology names, compared case-insensitively
  terms: string[]; // free-text "what they do" (the form's Category tags), matched on keywords/specialties/name/site/about
  ignored: string[]; // form criteria the harvest data can't filter on
  unknownLocations: string[];
  // Optional, set by the "describe your business" search (icp-interpret.ts) or edited by hand. Solr only
  // (MongoDB applies excludeCountries and excludeJunk is ignored there).
  excludeCountries?: string[]; // HQ countries to leave out
  avoidStaffIn?: string[]; // leave out companies with 10%+ of their workforce in these countries (workforce data)
  boostTerms?: string[]; // rank higher when present, not required
  excludeTerms?: string[]; // leave out companies whose industry/name/keywords/specialties say this
  excludeJunk?: boolean; // leave out placeholder pages ("Self", "Freelance"...), see sizeSignals in solr.ts
};

// Region names offered by the form (icp-form.tsx LOCATIONS) -> HQ countries.
export const REGION_COUNTRIES: Record<string, string[]> = {
  "europe": ["AL", "AD", "AT", "BY", "BE", "BA", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IS", "IE", "IT", "XK", "LV", "LI", "LT", "LU", "MT", "MD", "MC", "ME", "NL", "MK", "NO", "PL", "PT", "RO", "SM", "RS", "SK", "SI", "ES", "SE", "CH", "UA", "GB", "VA"],
  "southeast asia": ["BN", "KH", "ID", "LA", "MY", "MM", "PH", "SG", "TH", "TL", "VN"],
  "middle east": ["AE", "SA", "QA", "KW", "BH", "OM", "IL", "JO", "LB", "IQ", "IR", "SY", "YE", "TR", "EG", "PS"],
  "north america": ["US", "CA", "MX"],
  "latin america": ["AR", "BO", "BR", "CL", "CO", "CR", "CU", "DO", "EC", "SV", "GT", "HN", "MX", "NI", "PA", "PY", "PE", "PR", "UY", "VE"],
  "apac": ["AU", "NZ", "SG", "IN", "JP", "KR", "CN", "HK", "TW", "MY", "ID", "TH", "PH", "VN"],
  "anz": ["AU", "NZ"],
  "uk & ireland": ["GB", "IE"],
};

const clean = (arr?: string[]) => (arr || []).map((x) => String(x || "").trim()).filter((x) => x && !isAny(x));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function criteriaFrom(icp: IcpLike): HarvestCriteria {
  const on = (k: string) => !icp.criteria || icp.criteria.includes(k);
  const countries = new Set<string>();
  const unknownLocations: string[] = [];
  for (const loc of on("geography") ? clean(icp.locations) : []) {
    const region = REGION_COUNTRIES[loc.toLowerCase()];
    if (region) { region.forEach((c) => countries.add(c)); continue; }
    const cc = countryCode(loc);
    if (cc) countries.add(cc); else unknownLocations.push(loc);
  }
  const ignored: string[] = [];
  if (on("mau") && (num(icp.mauMin) !== null || num(icp.mauMax) !== null)) ignored.push("Monthly active users");
  if (on("stores") && (num(icp.storesMin) !== null || num(icp.storesMax) !== null)) ignored.push("Store count");
  if (on("funding") && clean(icp.fundingStages).length) ignored.push("Funding stage");
  if (on("business") && icp.businessModel && !isAny(icp.businessModel)) ignored.push("Business model");
  return {
    industries: clean(icp.industries),
    countries: Array.from(countries),
    empMin: on("size") ? num(icp.sizeMin) : null,
    empMax: on("size") ? num(icp.sizeMax) : null,
    revMin: on("revenue") ? num(icp.revenueMin) : null,
    revMax: on("revenue") ? num(icp.revenueMax) : null,
    tech: clean(icp.technologies),
    terms: on("category") ? clean(icp.categories) : [],
    ignored,
    unknownLocations,
  };
}

// Blitz revenue ranges ("$1M-$10M", "$10M - $50M", "$1B+", "< $1M", "1-10M") -> [min, max] in USD.
// null when the string has no number. An open top ("$1B+") gets max = Infinity.
export function parseRevenue(s: string | null | undefined): [number, number] | null {
  const t = String(s || "").toUpperCase().replace(/,/g, "");
  if (!t.trim()) return null;
  const unit = (u: string) => (u === "K" ? 1e3 : u === "M" ? 1e6 : u === "B" ? 1e9 : u === "T" ? 1e12 : 1);
  const nums = Array.from(t.matchAll(/(\d+(?:\.\d+)?)\s*([KMBT])?/g)).map((m) => ({ v: Number(m[1]), u: m[2] || "" }));
  if (nums.length === 0) return null;
  // "1-10M": the unit of the second number applies to the first too.
  const lastUnit = nums[nums.length - 1].u;
  const vals = nums.map((n) => n.v * unit(n.u || lastUnit));
  if (/^\s*[<≤]|UNDER|LESS THAN|BELOW/.test(t)) return [0, vals[0]];
  if (/\+|OVER|MORE THAN|ABOVE/.test(t) && vals.length === 1) return [vals[0], Infinity];
  return vals.length === 1 ? [vals[0], vals[0]] : [Math.min(vals[0], vals[1]), Math.max(vals[0], vals[1])];
}

// A company's revenue range overlaps the wanted [min, max] (either side may be open).
export function revenueOverlaps(range: [number, number] | null, min: number | null, max: number | null): boolean {
  if (!range) return false;
  // Buckets that only touch the edge don't count: for $1M-$100M, "<$1M" and "$100M-$1B" are out.
  // A single value ("$5M") counts when it is inside the range, edges included.
  if (range[0] === range[1]) return (max === null || range[0] <= max) && (min === null || range[0] >= min);
  return (max === null || range[0] < max) && (min === null || range[1] > min);
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
