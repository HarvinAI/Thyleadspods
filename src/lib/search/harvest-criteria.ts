import { countryCode } from "@/lib/enterprise/countries";
import { resolvePlace, type Place } from "@/lib/enterprise/place-resolve";
import { isAny, splitLocations, staffMinPct } from "@/lib/enterprise/data-building-rules";


export type IcpLike = {
  name?: string; industries?: string[]; locations?: string[]; staffLocations?: string[]; excludeStaffLocations?: string[]; staffMinPct?: number | null; excludeLocations?: string[]; locationMode?: string;
  sizeMin?: number | null; sizeMax?: number | null; revenueMin?: number | null; revenueMax?: number | null;
  mauMin?: number | null; mauMax?: number | null; storesMin?: number | null; storesMax?: number | null;
  technologies?: string[]; businessModel?: string; fundingStages?: string[]; categories?: string[]; criteria?: string[];
};

export type HarvestCriteria = {
  industries: string[];
  countries: string[];
  empMin: number | null; empMax: number | null;
  revMin: number | null; revMax: number | null;
  tech: string[];
  terms: string[];
  ignored: string[];
  unknownLocations: string[];
  excludeCountries?: string[];
  excludePlaces?: Place[];
  avoidStaffIn?: string[];
  avoidStaffMinPct?: number;
  staffIn?: string[];
  staffMinPct?: number;
  staffOrHq?: boolean;
  places?: Place[];
  boostTerms?: string[];
  excludeTerms?: string[];
  excludeJunk?: boolean;
};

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

export function countryCodesOf(locations: string[] | undefined, unknown: string[] = []): string[] {
  const out = new Set<string>();
  for (const loc of clean(locations)) {
    const region = REGION_COUNTRIES[loc.toLowerCase()];
    if (region) { region.forEach((c) => out.add(c)); continue; }
    const cc = countryCode(loc) || resolvePlace(loc)?.cc || "";
    if (cc) out.add(cc); else unknown.push(loc);
  }
  return Array.from(out);
}

export function geographyOf(locations: string[] | undefined, unknown: string[] = []): { countries: string[]; places: Place[] } {
  const countries = new Set<string>();
  const places: Place[] = [];
  for (const loc of clean(locations)) {
    const region = REGION_COUNTRIES[loc.toLowerCase()];
    if (region) { region.forEach((c) => countries.add(c)); continue; }
    const cc = countryCode(loc);
    if (cc) { countries.add(cc); continue; }
    const place = resolvePlace(loc);
    if (place) places.push(place); else unknown.push(loc);
  }
  return { countries: Array.from(countries), places: places.filter((p) => !countries.has(p.cc)) };
}

export function criteriaFrom(icp: IcpLike): HarvestCriteria {
  const on = (k: string) => !icp.criteria || icp.criteria.includes(k);
  const unknownLocations: string[] = [];
  const split = splitLocations(icp);
  const geo = geographyOf(on("geography") ? split.locations : [], unknownLocations);
  const picked = geographyOf(on("geography") ? split.excludeLocations : [], unknownLocations);
  const countries = new Set(geo.countries);
  const staffIn = countryCodesOf(on("workforce") ? icp.staffLocations : [], unknownLocations);
  const staffOut = countryCodesOf(on("workforce") ? icp.excludeStaffLocations : [], unknownLocations);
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
    // No Company Location chosen: the workforce countries also count as HQ countries (HQ there OR staff there).
    ...(staffIn.length ? { staffIn, staffMinPct: staffMinPct(icp.staffMinPct), ...(!countries.size && !geo.places.length ? { staffOrHq: true } : {}) } : {}),
    ...(staffOut.length ? { avoidStaffIn: staffOut, avoidStaffMinPct: staffMinPct(icp.staffMinPct) } : {}),
    ...(geo.places.length ? { places: geo.places } : {}),
    ...(picked.countries.length ? { excludeCountries: picked.countries } : {}),
    ...(picked.places.length ? { excludePlaces: picked.places } : {}),
  };
}

export function parseRevenue(s: string | null | undefined): [number, number] | null {
  const t = String(s || "").toUpperCase().replace(/,/g, "");
  if (!t.trim()) return null;
  const unit = (u: string) => (u === "K" ? 1e3 : u === "M" ? 1e6 : u === "B" ? 1e9 : u === "T" ? 1e12 : 1);
  const nums = Array.from(t.matchAll(/(\d+(?:\.\d+)?)\s*([KMBT])?/g)).map((m) => ({ v: Number(m[1]), u: m[2] || "" }));
  if (nums.length === 0) return null;
  const lastUnit = nums[nums.length - 1].u;
  const vals = nums.map((n) => n.v * unit(n.u || lastUnit));
  if (/^\s*[<≤]|UNDER|LESS THAN|BELOW/.test(t)) return [0, vals[0]];
  if (/\+|OVER|MORE THAN|ABOVE/.test(t) && vals.length === 1) return [vals[0], Infinity];
  return vals.length === 1 ? [vals[0], vals[0]] : [Math.min(vals[0], vals[1]), Math.max(vals[0], vals[1])];
}

export function revenueOverlaps(range: [number, number] | null, min: number | null, max: number | null): boolean {
  if (!range) return false;
  if (range[0] === range[1]) return (max === null || range[0] <= max) && (min === null || range[0] >= min);
  return (max === null || range[0] < max) && (min === null || range[1] > min);
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
