import { COUNTRY_CAP, EMP_BOUNDS, MAX_EMPLOYEES, YEAR_BUCKETS, splitRange } from "@/lib/enterprise/country-harvest";

// Category harvest slicing. Blitz stops paging one search at 50,000 results.
// Level 1: the category's filters cut into 32 slices, employee band (Blitz's size bucket) × sales region.
//   Big categories have many slices over the cap (Healthcare, "1-10 employees, NORAM": hundreds of thousands),
//   and only the first 50,000 of those used to be reachable.
// So every slice is counted first (1-record probe) and a slice over the cap is split further, like the country
// harvest:
//   2. the category's industries, halved until single industries (nothing lost: a company has one industry),
//   3. founded year (companies without one can't be selected here: counted as unreachable),
//   4. LinkedIn employee count (companies without one: unreachable).
// Jobs that ran under the old fixed 32 slices keep that work: a level-1 slice the old walk already finished
// (`pre`) that turns out to be under the cap was fetched completely, so it's marked done without buying it again.
// This file is pure (no I/O); the worker step lives in blitz-harvest.ts.

export const CATEGORY_BANDS = ["10001+", "5001-10000", "1001-5000", "501-1000", "201-500", "51-200", "11-50", "1-10"];
export const CATEGORY_REGIONS = ["NORAM", "EMEA", "APAC", "LATAM"];
export const CATEGORY_ROOTS = CATEGORY_BANDS.length * CATEGORY_REGIONS.length;

export type CategorySlice = {
  band: string;
  region: string;
  ind?: string[]; // absent = the category's own industry filter
  yr?: [number, number];
  emp?: [number, number];
  state: "count" | "walk" | "split" | "done";
  total: number | null;
  fetched: number;
  cursor: string | null;
  parent: number; // -1 for the 32 level-1 slices
  splitBy?: "ind" | "yr" | "emp";
  children?: number[];
  diff?: number; // parent total minus the sum of its children's totals, once all are counted
  capped?: boolean; // over the cap and can't be split further: only its first 50,000 are reachable
  pre?: boolean; // fully walked by the old fixed-slice harvest (only meaningful while under the cap)
};

// The 32 level-1 slices. `old` is the job's progress under the old fixed slices: slices before `slice` were
// walked to the end (or to the 50,000 cap), the one at `slice` was in progress (its cursor carries over).
export function categoryRootSlices(industries: string[], old: { slice?: number; sliceFetched?: number; cursor?: string | null }): CategorySlice[] {
  const done = typeof old.slice === "number" ? old.slice : 0;
  const out: CategorySlice[] = [];
  let i = 0;
  for (const band of CATEGORY_BANDS) {
    for (const region of CATEGORY_REGIONS) {
      const s: CategorySlice = { band, region, state: "count", total: null, fetched: 0, cursor: null, parent: -1 };
      if (industries.length > 1) s.ind = industries;
      if (i < done) s.pre = true;
      else if (i === done && old.cursor) { s.fetched = old.sliceFetched || 0; s.cursor = old.cursor; }
      out.push(s);
      i++;
    }
  }
  return out;
}

export function categorySliceFilters(base: Record<string, unknown>, s: CategorySlice): Record<string, unknown> {
  const company = { ...((base.company as Record<string, unknown>) || {}) };
  company.employee_range = [s.band];
  company.hq = { ...((company.hq as Record<string, unknown>) || {}), sales_region: [s.region] };
  if (s.ind) company.industry = { ...((company.industry as Record<string, unknown>) || {}), include: s.ind };
  if (s.yr) company.founded_year = { min: s.yr[0], max: s.yr[1] };
  // Never employee max 0 (Blitz reads 0 as "no limit").
  if (s.emp) company.employee_count = { min: s.emp[0], max: Math.min(MAX_EMPLOYEES, Math.max(1, s.emp[1])) };
  return { ...base, company };
}

export function categorySliceLabel(s: CategorySlice): string {
  const ind = !s.ind ? "" : s.ind.length === 1 ? ` · ${s.ind[0]}` : ` · ${s.ind.length} industries`;
  const yr = !s.yr ? "" : s.yr[0] === s.yr[1] ? ` · founded ${s.yr[0]}` : ` · founded ${s.yr[0] <= 1 ? "before " + (s.yr[1] + 1) : s.yr[1] >= 9999 ? s.yr[0] + "+" : `${s.yr[0]}-${s.yr[1]}`}`;
  const emp = !s.emp ? "" : s.emp[0] === s.emp[1] ? ` · ${s.emp[0]} on LinkedIn` : ` · ${s.emp[0]}-${s.emp[1] >= MAX_EMPLOYEES ? "max" : s.emp[1]} on LinkedIn`;
  return `${s.band} employees, ${s.region}${ind}${yr}${emp}`;
}

type Part = Pick<CategorySlice, "band" | "region" | "ind" | "yr" | "emp">;

// The children of a slice that is over the cap, or null when it can't be split any further.
export function splitCategorySlice(s: CategorySlice): { by: "ind" | "yr" | "emp"; children: Part[] } | null {
  const base: Part = { band: s.band, region: s.region, ind: s.ind, yr: s.yr, emp: s.emp };
  if (!s.yr && !s.emp && s.ind && s.ind.length > 1) {
    const mid = Math.ceil(s.ind.length / 2);
    return { by: "ind", children: [s.ind.slice(0, mid), s.ind.slice(mid)].map((ind) => ({ ...base, ind })) };
  }
  if (!s.emp) {
    if (!s.yr) return { by: "yr", children: YEAR_BUCKETS.map((yr) => ({ ...base, yr })) };
    if (s.yr[1] > s.yr[0]) return { by: "yr", children: splitRange(s.yr[0], s.yr[1], []).map((yr) => ({ ...base, yr })) };
    return { by: "emp", children: splitRange(1, MAX_EMPLOYEES, EMP_BOUNDS).map((emp) => ({ ...base, emp })) };
  }
  if (s.emp[1] > s.emp[0]) return { by: "emp", children: splitRange(s.emp[0], s.emp[1], EMP_BOUNDS).map((emp) => ({ ...base, emp })) };
  return null;
}

export function nextCategorySlice(slices: CategorySlice[]): number {
  const c = slices.findIndex((s) => s.state === "count");
  if (c >= 0) return c;
  return slices.findIndex((s) => s.state === "walk");
}

export type CategorySummary = {
  slices: number; done: number; toCount: number; toWalk: number; split: number; capped: number;
  // Sum of the 32 level-1 counts once all are counted; the category total minus it is companies Blitz has no
  // size band or sales region for (no slice can reach them).
  sliced: number | null; noBand: number; gap: number; unreachable: number; current: string;
};

export function summariseCategory(slices: CategorySlice[], categoryTotal: number | null | undefined): CategorySummary {
  const by = { count: 0, walk: 0, split: 0, done: 0 };
  let gap = 0, unreachable = 0, capped = 0;
  for (const s of slices) {
    by[s.state] += 1;
    if (typeof s.diff === "number") {
      if (s.splitBy === "ind") gap += s.diff;
      else unreachable += Math.max(0, s.diff);
    }
    if (s.capped && typeof s.total === "number") { capped += 1; unreachable += Math.max(0, s.total - COUNTRY_CAP); }
  }
  const roots = slices.filter((s) => s.parent === -1);
  const sliced = roots.length > 0 && roots.every((s) => typeof s.total === "number") ? roots.reduce((a, s) => a + (s.total as number), 0) : null;
  const noBand = sliced !== null && typeof categoryTotal === "number" ? Math.max(0, categoryTotal - sliced) : 0;
  const i = nextCategorySlice(slices);
  return { slices: slices.length, done: by.done, toCount: by.count, toWalk: by.walk, split: by.split, capped, sliced, noBand, gap, unreachable, current: i >= 0 ? categorySliceLabel(slices[i]) : "" };
}
