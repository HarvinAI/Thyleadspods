import { STANDARD_INDUSTRIES } from "@/lib/enterprise/industries";

// Country harvest: every company headquartered in one country, regardless of industry.
// Blitz stops paging one search at 50,000 results, so the country is cut into slices that each fit:
//   1. LinkedIn employee count (exact numeric ranges, split ever finer down to a single number),
//   2. then industry groups (Blitz's full list plus "Unknown", so companies without an industry are kept),
//   3. then founded year (companies with no founded year can't be selected at this level; counted as unreachable).
// Each slice is counted first with a 1-record probe (Blitz returns total_results), split if it's over the cap,
// otherwise walked page by page. When all children of a split are counted, their totals are compared with the
// parent's: for employee and industry splits they should add up (a "gap" means Blitz's range edges don't behave
// as assumed); for year splits the difference is the companies without a founded year.
// This file is pure (no I/O) so the splitting can be tested; the worker step lives in blitz-harvest.ts.

export const COUNTRY_CAP = 50_000;
export const MAX_EMPLOYEES = 1_000_000;
export const DEFAULT_COUNTRY_TARGET = 5_000_000;
export const MAX_COUNTRY_TARGET = 20_000_000;
export const DEFAULT_COUNTRY_DAILY_CAP = 10_000;

// Blitz's industry list (ours misses "Artificial Intelligence") plus "Unknown" for companies with none on file.
export const ALL_INDUSTRIES = Array.from(new Set([...STANDARD_INDUSTRIES, "Artificial Intelligence", "Unknown"]));
const INDUSTRY_CHUNK = 50; // Blitz takes at most 50 values in one include

// Employee-count cut points: dense at the small end, where most companies are.
export const EMP_BOUNDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000, 7500, 10000, 20000, 50000];
export const YEAR_BUCKETS: Array<[number, number]> = [[1, 1989], [1990, 1999], [2000, 2004], [2005, 2009], [2010, 2012], [2013, 2015], [2016, 2017], [2018, 2019], [2020, 2020], [2021, 2021], [2022, 2022], [2023, 2023], [2024, 2024], [2025, 2025], [2026, 9999]];

export type SliceState = "count" | "walk" | "split" | "done";
export type CountrySlice = {
  emp: [number, number];
  ind?: string[]; // absent = every industry
  yr?: [number, number]; // absent = any founded year (including none)
  state: SliceState;
  total: number | null;
  fetched: number;
  cursor: string | null;
  parent: number; // index of the parent slice, -1 for the root
  splitBy?: "emp" | "ind" | "yr";
  children?: number[];
  diff?: number; // parent total minus the sum of its children's totals, once all are counted
  capped?: boolean; // over the cap and can't be split further: only its first 50,000 are reachable
};

export function rootSlice(minEmployees: number): CountrySlice {
  return { emp: [Math.max(1, Math.round(minEmployees) || 1), MAX_EMPLOYEES], state: "count", total: null, fetched: 0, cursor: null, parent: -1 };
}

// Blitz filters for one slice. Never sends employee max 0 (Blitz treats 0 as "no limit").
export function sliceFilters(country: string, s: CountrySlice): Record<string, unknown> {
  const company: Record<string, unknown> = {
    hq: { country_code: [country] },
    employee_count: { min: s.emp[0], max: Math.min(MAX_EMPLOYEES, Math.max(1, s.emp[1])) },
  };
  if (s.ind) company.industry = { include: s.ind };
  if (s.yr) company.founded_year = { min: s.yr[0], max: s.yr[1] };
  return { company };
}

export function sliceLabel(s: CountrySlice): string {
  const emp = s.emp[0] === s.emp[1] ? `${s.emp[0]} employees` : s.emp[1] >= MAX_EMPLOYEES ? `${s.emp[0]}+ employees` : `${s.emp[0]}-${s.emp[1]} employees`;
  const ind = !s.ind ? "" : s.ind.length === 1 ? ` · ${s.ind[0]}` : ` · ${s.ind.length} industries (${s.ind[0]}…)`;
  const yr = !s.yr ? "" : s.yr[0] === s.yr[1] ? ` · founded ${s.yr[0]}` : ` · founded ${s.yr[0] <= 1 ? "before " + (s.yr[1] + 1) : s.yr[1] >= 9999 ? s.yr[0] + "+" : `${s.yr[0]}-${s.yr[1]}`}`;
  return emp + ind + yr;
}

export function splitRange(lo: number, hi: number, bounds: number[]): Array<[number, number]> {
  const cuts = Array.from(new Set([lo, ...bounds.filter((b) => b > lo && b <= hi), hi + 1])).sort((a, b) => a - b);
  let parts: Array<[number, number]> = [];
  for (let i = 0; i < cuts.length - 1; i++) parts.push([cuts[i], cuts[i + 1] - 1]);
  if (parts.length < 2 && hi > lo) {
    const mid = Math.floor((lo + hi) / 2);
    parts = [[lo, mid], [mid + 1, hi]];
  }
  return parts;
}

// The children of a slice that is over the cap, or null when it can't be split any further.
export function splitSlice(s: CountrySlice): { by: "emp" | "ind" | "yr"; children: Array<Pick<CountrySlice, "emp" | "ind" | "yr">> } | null {
  const base = { emp: s.emp, ind: s.ind, yr: s.yr };
  if (s.emp[1] > s.emp[0] && !s.ind && !s.yr) {
    return { by: "emp", children: splitRange(s.emp[0], s.emp[1], EMP_BOUNDS).map((emp) => ({ ...base, emp })) };
  }
  if (!s.ind) {
    const groups: string[][] = [];
    for (let i = 0; i < ALL_INDUSTRIES.length; i += INDUSTRY_CHUNK) groups.push(ALL_INDUSTRIES.slice(i, i + INDUSTRY_CHUNK));
    return { by: "ind", children: groups.map((ind) => ({ ...base, ind })) };
  }
  if (s.ind.length > 1) {
    const mid = Math.ceil(s.ind.length / 2);
    return { by: "ind", children: [s.ind.slice(0, mid), s.ind.slice(mid)].map((ind) => ({ ...base, ind })) };
  }
  if (!s.yr) return { by: "yr", children: YEAR_BUCKETS.map((yr) => ({ ...base, yr })) };
  if (s.yr[1] > s.yr[0]) return { by: "yr", children: splitRange(s.yr[0], s.yr[1], []).map((yr) => ({ ...base, yr })) };
  return null;
}

// Next slice to work on: counts first (so splitting happens early and the total is known), then walks.
export function nextSlice(slices: CountrySlice[]): number {
  const c = slices.findIndex((s) => s.state === "count");
  if (c >= 0) return c;
  return slices.findIndex((s) => s.state === "walk");
}

export type CountrySummary = {
  slices: number; done: number; toCount: number; toWalk: number; split: number; capped: number;
  countryTotal: number | null; gap: number; unreachable: number; current: string;
};

export function summarise(slices: CountrySlice[]): CountrySummary {
  let gap = 0;
  let unreachable = 0;
  const by: Record<SliceState, number> = { count: 0, walk: 0, split: 0, done: 0 };
  let capped = 0;
  for (const s of slices) {
    by[s.state] += 1;
    if (typeof s.diff === "number") {
      if (s.splitBy === "yr") unreachable += Math.max(0, s.diff);
      else gap += s.diff;
    }
    if (s.capped && typeof s.total === "number") { capped += 1; unreachable += Math.max(0, s.total - COUNTRY_CAP); }
  }
  const i = nextSlice(slices);
  return {
    slices: slices.length, done: by.done, toCount: by.count, toWalk: by.walk, split: by.split, capped,
    countryTotal: slices[0]?.total ?? null, gap, unreachable, current: i >= 0 ? sliceLabel(slices[i]) : "",
  };
}
