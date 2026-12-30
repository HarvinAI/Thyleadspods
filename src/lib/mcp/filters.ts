import { z } from "zod";
import { COUNTRIES, countryCode } from "@/lib/enterprise/countries";
import { STAFF_PCT_FLOOR, STAFF_PCT_MAX, isAny } from "@/lib/enterprise/data-building-rules";
import { ENRICH_MENU, TITLE_SUGGESTIONS } from "@/lib/enterprise/build-fields";
import { INDUSTRY_OPTIONS, POPULAR_INDUSTRIES } from "@/lib/enterprise/industries";
import placeOptions from "@/lib/enterprise/place-options.json";
import { ALL_KNOWN_TITLES, ICP_CATEGORIES } from "@/lib/enterprise/sdr-watchlist-icp";
import { REGION_COUNTRIES, countryCodesOf, geographyOf } from "@/lib/search/harvest-criteria";

const names = (max: number, about: string) => z.array(z.string().max(120)).max(max).optional().describe(about);

export const FILTERS = {
  industries: names(20, "Exact Harvin industry names, e.g. 'Software Development'. Look them up with harvin_options field=industries. 'Any' for every industry"),
  locations: names(30, "Company HQ: countries, states, cities or regions to include, e.g. 'India', 'Maharashtra, India', 'Europe'"),
  exclude_locations: names(30, "Company HQ: places to leave out"),
  workforce_locations: names(30, "Countries where the company's staff work. Combined with company HQ, both must match"),
  exclude_workforce_locations: names(30, "Leave out companies with this share of staff or more in these countries"),
  workforce_min_percent: z.number().int().min(STAFF_PCT_FLOOR).max(STAFF_PCT_MAX).optional().describe(`Minimum share of staff in the workforce countries, ${STAFF_PCT_FLOOR} to ${STAFF_PCT_MAX}. Default ${STAFF_PCT_FLOOR}`),
  size_min: z.number().int().min(0).optional().describe("Minimum employees"),
  size_max: z.number().int().min(0).optional().describe("Maximum employees"),
  name: z.string().max(80).optional().describe("Only companies whose name or website contains this"),
  show: z.enum(["all", "net_new", "saved"]).optional().describe("all = every match, net_new = not in your lists yet, saved = already in your lists. Default all"),
  list_ids: names(50, "With show=saved: only companies in these lists"),
  score_fit: z.boolean().optional().describe("Score every match against the Company Profile and put the best first. Free"),
};

export const FiltersObject = z.object(FILTERS);
export type Filters = z.infer<typeof FiltersObject>;

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const INDUSTRY_BY_NAME = new Map(INDUSTRY_OPTIONS.map((x) => [norm(x), x]));

const INDUSTRY_WORDS: Record<string, string[]> = {
  bfsi: ["Banking", "Financial Services", "Insurance", "Capital Markets", "Investment Management"],
  fintech: ["Financial Services", "Banking", "Software Development"],
  finance: ["Financial Services", "Banking", "Capital Markets", "Investment Management"],
  saas: ["Software Development", "Technology; Information and Internet", "IT Services and IT Consulting"],
  software: ["Software Development", "IT Services and IT Consulting", "Information Technology and Services"],
  tech: ["Technology; Information and Internet", "Software Development", "IT Services and IT Consulting", "Information Technology and Services"],
  it: ["IT Services and IT Consulting", "Information Technology and Services", "Software Development"],
  ecommerce: ["Online and Mail Order Retail", "Internet Marketplace Platforms", "Retail"],
  "e commerce": ["Online and Mail Order Retail", "Internet Marketplace Platforms", "Retail"],
  d2c: ["Consumer Goods", "Retail Apparel and Fashion", "Personal Care Product Manufacturing", "Online and Mail Order Retail"],
  healthcare: ["Hospitals and Health Care", "Medical Equipment Manufacturing", "Pharmaceutical Manufacturing"],
  health: ["Hospitals and Health Care", "Wellness and Fitness Services", "Medical Equipment Manufacturing"],
  pharma: ["Pharmaceutical Manufacturing", "Biotechnology Research"],
  edtech: ["E-Learning Providers", "Education", "Higher Education"],
  logistics: ["Transportation; Logistics; Supply Chain and Storage", "Truck Transportation"],
  marketing: ["Marketing Services", "Advertising Services"],
  hr: ["Human Resources Services", "Staffing and Recruiting"],
  recruitment: ["Staffing and Recruiting", "Human Resources Services"],
  cybersecurity: ["Computer and Network Security"],
  fashion: ["Retail Apparel and Fashion", "Apparel and Fashion", "Apparel Manufacturing"],
  beauty: ["Cosmetics", "Personal Care Product Manufacturing"],
  food: ["Food and Beverage Services", "Food and Beverage Manufacturing"],
  travel: ["Travel Arrangements", "Hospitality"],
  energy: ["Renewable Energy Power Generation", "Oil and Gas"],
};

export function searchIndustries(q: string, limit = 15): string[] {
  const n = norm(q);
  if (!n) return POPULAR_INDUSTRIES.slice(0, limit);
  const words = n.split(" ").filter((w) => w.length > 1);
  const alias = INDUSTRY_WORDS[n] || words.flatMap((w) => INDUSTRY_WORDS[w] || []);
  const ranked = INDUSTRY_OPTIONS.map((x) => {
    const parts = norm(x).split(" ");
    const hits = words.filter((w) => w !== "and" && parts.some((p) => p.startsWith(w) || (p.length > 4 && w.startsWith(p)))).length;
    return { x, rank: norm(x) === n ? 100 : hits };
  }).filter((r) => r.rank > 0).sort((a, b) => b.rank - a.rank || a.x.length - b.x.length).map((r) => r.x);
  return Array.from(new Set([...(INDUSTRY_BY_NAME.has(n) ? [INDUSTRY_BY_NAME.get(n)!] : []), ...alias, ...ranked])).slice(0, limit);
}

const PLACES = placeOptions.options as string[];
const PLACE_ALIASES = placeOptions.aliases as Record<string, string>;
const TOP_PLACES = ["India", "United States", "United Kingdom", "Singapore", "United Arab Emirates", "Germany", "Canada", "Australia", "Europe", "Southeast Asia", "Middle East"];
const REGIONS = Object.keys(REGION_COUNTRIES).map((r) => (r === "apac" || r === "anz" ? r.toUpperCase() : r === "uk & ireland" ? "UK & Ireland" : r.replace(/\b[a-z]/g, (c) => c.toUpperCase())));

function pickBy(all: string[], q: string, limit: number): string[] {
  const n = norm(q);
  return all.map((x) => ({ x, at: norm(x).startsWith(n) ? 0 : norm(x).includes(n) ? 1 : 9 })).filter((r) => r.at < 9).sort((a, b) => a.at - b.at || a.x.length - b.x.length).slice(0, limit).map((r) => r.x);
}

export function searchPlaces(q: string, countriesOnly = false, limit = 15): string[] {
  if (!norm(q)) return (countriesOnly ? TOP_PLACES.filter((x) => countryCode(x)) : TOP_PLACES).slice(0, limit);
  const countries = COUNTRIES.map((c) => c.name);
  return pickBy(countriesOnly ? [...countries, ...REGIONS] : [...countries, ...REGIONS, ...PLACES], PLACE_ALIASES[norm(q)] || q, limit);
}

export function searchTitles(q: string, limit = 20): string[] {
  const all = Array.from(new Set([...TITLE_SUGGESTIONS, ...ALL_KNOWN_TITLES]));
  const n = norm(q);
  if (!n) return TITLE_SUGGESTIONS.slice(0, limit);
  const team = ICP_CATEGORIES.find((c) => norm(c.label).split(" ").includes(n));
  const words = n.split(" ");
  const hits = all.filter((t) => words.every((w) => norm(t).split(" ").some((p) => p.startsWith(w))));
  return Array.from(new Set([...(team ? [...team.titles, ...team.suggested] : []), ...hits])).slice(0, limit);
}

function resolvePlaceName(text: string): string {
  const t = text.trim();
  if (!t || t.includes(",") || countryCode(t) || REGION_COUNTRIES[t.toLowerCase()]) return t;
  const target = norm(PLACE_ALIASES[norm(t)] || t);
  return PLACES.find((o) => norm(o.split(",")[0]) === target) || t;
}

const clean = (v?: string[]) => Array.from(new Set((v || []).map((x) => x.trim()).filter(Boolean)));

export type SearchIcp = {
  industries: string[]; locations: string[]; excludeLocations: string[]; staffLocations: string[]; excludeStaffLocations: string[];
  staffMinPct: number; sizeMin: number | null; sizeMax: number | null;
};

export function icpFrom(f: Filters): { icp: SearchIcp; problems: string[] } {
  const problems: string[] = [];
  const industries = clean(f.industries).map((x) => {
    if (isAny(x)) return "Any";
    const hit = INDUSTRY_BY_NAME.get(norm(x));
    if (hit) return hit;
    const close = searchIndustries(x, 6);
    problems.push(`“${x}” isn't a Harvin industry.${close.length ? ` Closest: ${close.join(" | ")}.` : " Look it up with harvin_options field=industries."}`);
    return "";
  }).filter(Boolean);
  const places = (list: string[] | undefined, label: string) => {
    const out = clean(list).map(resolvePlaceName).filter((x) => !isAny(x));
    const unknown: string[] = [];
    geographyOf(out, unknown);
    for (const u of unknown) { const close = searchPlaces(u, false, 5); problems.push(`${label}: “${u}” isn't a place Harvin knows.${close.length ? ` Closest: ${close.join(" | ")}.` : ""}`); }
    return out;
  };
  const countries = (list: string[] | undefined, label: string) => {
    const out = clean(list).filter((x) => !isAny(x));
    const unknown: string[] = [];
    countryCodesOf(out, unknown);
    for (const u of unknown) problems.push(`${label}: “${u}” isn't a country Harvin knows.`);
    return out;
  };
  const icp: SearchIcp = {
    industries: industries.includes("Any") ? ["Any"] : industries,
    locations: places(f.locations, "Company HQ"), excludeLocations: places(f.exclude_locations, "Excluded HQ"),
    staffLocations: countries(f.workforce_locations, "Workforce location"), excludeStaffLocations: countries(f.exclude_workforce_locations, "Excluded workforce location"),
    staffMinPct: f.workforce_min_percent ?? STAFF_PCT_FLOOR, sizeMin: f.size_min ?? null, sizeMax: f.size_max ?? null,
  };
  if (icp.sizeMin !== null && icp.sizeMax !== null && icp.sizeMin > icp.sizeMax) problems.push("The minimum company size is larger than the maximum.");
  return { icp, problems };
}

export const scopeOf = (show?: string) => (show === "net_new" ? "new" : show === "saved" ? "saved" : "all");

export function peopleCountries(list?: string[]): { codes: string[]; unknown: string[] } {
  const codes: string[] = [], unknown: string[] = [];
  for (const x of clean(list).filter((v) => !isAny(v))) {
    const code = countryCode(x);
    if (code && COUNTRIES.some((c) => c.code === code)) codes.push(code); else unknown.push(x);
  }
  return { codes: Array.from(new Set(codes)), unknown };
}

export const SIZE_BANDS = [
  { label: "1 to 10 (micro)", size_min: 1, size_max: 10 },
  { label: "11 to 50 (small)", size_min: 11, size_max: 50 },
  { label: "51 to 200 (mid-size)", size_min: 51, size_max: 200 },
  { label: "201 to 1,000 (mid-market)", size_min: 201, size_max: 1000 },
  { label: "1,001 to 5,000 (large)", size_min: 1001, size_max: 5000 },
  { label: "5,001 and up (enterprise)", size_min: 5001 },
];

export const FIT_BANDS = [
  { value: "high", label: "High fit", range: "80 and up" },
  { value: "medium", label: "Medium fit", range: "60 to 79" },
  { value: "low", label: "Low fit", range: "under 60" },
] as const;
export const bandOf = (score: number) => (score >= 80 ? "high" : score >= 60 ? "medium" : "low");

export const SENIORITIES = ["C-Level", "Founder", "VP", "Head", "Director", "Manager", "Individual Contributor"];

export const OPTION_FIELDS = ["industries", "locations", "workforce_locations", "company_size", "show", "score_fit", "fit", "job_titles", "people_locations", "people_per_company", "seniority", "details", "contact"] as const;
export type OptionField = (typeof OPTION_FIELDS)[number];
export const DETAIL_KEYS = ENRICH_MENU.map((c) => c.key);
