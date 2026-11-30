import { COUNTRY_CAP, EMP_BOUNDS, MAX_EMPLOYEES, YEAR_BUCKETS, splitRange } from "@/lib/enterprise/country-harvest";


export const CATEGORY_BANDS = ["10001+", "5001-10000", "1001-5000", "501-1000", "201-500", "51-200", "11-50", "1-10"];
export const CATEGORY_REGIONS = ["NORAM", "EMEA", "APAC", "LATAM"];
export const CATEGORY_ROOTS = CATEGORY_BANDS.length * CATEGORY_REGIONS.length;

export type CategorySlice = {
  band: string;
  region: string;
  ind?: string[];
  yr?: [number, number];
  emp?: [number, number];
  state: "count" | "walk" | "split" | "done";
  total: number | null;
  fetched: number;
  cursor: string | null;
  parent: number;
  splitBy?: "ind" | "yr" | "emp";
  children?: number[];
  diff?: number;
  capped?: boolean;
  pre?: boolean;
};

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
