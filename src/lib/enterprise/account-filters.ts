import { STATE_NAME_SET } from "@/lib/enterprise/state-names";

export type NumRange = { min?: number; max?: number };
export type FitBucket = "strong" | "medium" | "low";
export type NumKind = "employees" | "revenue" | "mau" | "stores";

export type AccountFilters = {
  q?: string;
  industry?: string[];
  country?: string[];
  city?: string[];
  state?: string[];
  location?: string;
  size?: string[];
  sizeRange?: NumRange;
  revenue?: string[];
  revenueRange?: NumRange;
  mau?: string[];
  mauRange?: NumRange;
  funding?: string[];
  stores?: string[];
  storesRange?: NumRange;
  category?: string[];
  businessModel?: string[];
  tech?: string[];
  fit?: FitBucket[];
  hasLeads?: "yes" | "no";
};

export type FieldKey =
  | "industry" | "country" | "location" | "category" | "business_type" | "technologies"
  | "funding_stage" | "employee_count" | "annual_revenue" | "mau" | "store_count";

export type FacetKey = "industry" | "country" | "city" | "state" | "category" | "businessModel" | "tech" | "funding" | "size" | "revenue" | "mau" | "stores";
export type FacetValue = { value: string; count: number };
export type FacetCounts = Partial<Record<FacetKey, FacetValue[]>>;
export type FacetRow = Partial<Record<FieldKey, string | string[] | null | undefined>>;

export type Bucket = { id: string; label: string; lo: number; hi: number };

export const SIZE_BUCKETS: Bucket[] = [
  { id: "1-10", label: "1-10", lo: 0, hi: 10 },
  { id: "11-50", label: "11-50", lo: 11, hi: 50 },
  { id: "51-200", label: "51-200", lo: 51, hi: 200 },
  { id: "201-500", label: "201-500", lo: 201, hi: 500 },
  { id: "501-1000", label: "501-1,000", lo: 501, hi: 1000 },
  { id: "1001-5000", label: "1,001-5,000", lo: 1001, hi: 5000 },
  { id: "5001-10000", label: "5,001-10,000", lo: 5001, hi: 10000 },
  { id: "10001+", label: "10,001+", lo: 10001, hi: Infinity },
];

export const REVENUE_BUCKETS: Bucket[] = [
  { id: "lt1m", label: "<$1M", lo: 0, hi: 1e6 },
  { id: "1m-10m", label: "$1M-$10M", lo: 1e6, hi: 1e7 },
  { id: "10m-50m", label: "$10M-$50M", lo: 1e7, hi: 5e7 },
  { id: "50m-100m", label: "$50M-$100M", lo: 5e7, hi: 1e8 },
  { id: "100m-500m", label: "$100M-$500M", lo: 1e8, hi: 5e8 },
  { id: "500m-1b", label: "$500M-$1B", lo: 5e8, hi: 1e9 },
  { id: "1b+", label: "$1B+", lo: 1e9, hi: Infinity },
];

export const MAU_BUCKETS: Bucket[] = [
  { id: "lt10k", label: "<10K", lo: 0, hi: 1e4 },
  { id: "10k-100k", label: "10K-100K", lo: 1e4, hi: 1e5 },
  { id: "100k-1m", label: "100K-1M", lo: 1e5, hi: 1e6 },
  { id: "1m-10m", label: "1M-10M", lo: 1e6, hi: 1e7 },
  { id: "10m+", label: "10M+", lo: 1e7, hi: Infinity },
];

export const STORE_BUCKETS: Bucket[] = [
  { id: "0", label: "0 / online only", lo: 0, hi: 0 },
  { id: "1-10", label: "1-10", lo: 1, hi: 10 },
  { id: "11-50", label: "11-50", lo: 11, hi: 50 },
  { id: "51-200", label: "51-200", lo: 51, hi: 200 },
  { id: "200+", label: "200+", lo: 201, hi: Infinity },
];

export const NOT_FOUND: Bucket = { id: "unknown", label: "Not found", lo: -1, hi: -1 };
const WITH_NOT_FOUND = new Set<NumKind>(["stores", "mau"]);
export const bucketChoices = (kind: NumKind): Bucket[] => (WITH_NOT_FOUND.has(kind) ? [...BUCKETS[kind], NOT_FOUND] : BUCKETS[kind]);

export const BUCKETS: Record<NumKind, Bucket[]> = { employees: SIZE_BUCKETS, revenue: REVENUE_BUCKETS, mau: MAU_BUCKETS, stores: STORE_BUCKETS };
const INCLUSIVE: Record<NumKind, boolean> = { employees: true, revenue: false, mau: false, stores: true };

export type FundingStage = { id: string; label: string; include: string; exclude?: string };

export const FUNDING_STAGES: FundingStage[] = [
  { id: "bootstrapped", label: "Bootstrapped", include: "bootstrap|self[\\s-]*funded|unfunded" },
  { id: "pre_seed", label: "Pre-seed", include: "pre[\\s-]*seed|angel" },
  { id: "seed", label: "Seed", include: "\\bseed\\b", exclude: "pre[\\s-]*seed" },
  { id: "series_a", label: "Series A", include: "series[\\s-]*a\\b" },
  { id: "series_b", label: "Series B", include: "series[\\s-]*b\\b" },
  { id: "series_c", label: "Series C", include: "series[\\s-]*c\\b" },
  { id: "series_d", label: "Series D+", include: "series[\\s-]*[d-z]\\b|late[\\s-]*stage|private[\\s-]*equity" },
  { id: "ipo", label: "IPO / Public", include: "\\bipo\\b|public|listed|\\bnse\\b|\\bbse\\b|nasdaq|nyse" },
  { id: "acquired", label: "Acquired", include: "acquir|merged" },
];

const FUNDING_PRIORITY = ["acquired", "ipo", "series_d", "series_c", "series_b", "series_a", "seed", "pre_seed", "bootstrapped"];

export const FIT_BUCKETS: { id: FitBucket; label: string }[] = [
  { id: "strong", label: "High" },
  { id: "medium", label: "Medium" },
  { id: "low", label: "Low" },
];

export const NUM_FIELD: Record<NumKind, FieldKey> = { employees: "employee_count", revenue: "annual_revenue", mau: "mau", stores: "store_count" };

const LIST_CAP = 50;
const TEXT_CAP = 120;

const CITY_ALIAS: Record<string, string> = {
  bangalore: "Bengaluru", "bengaluru urban": "Bengaluru", "bangalore urban": "Bengaluru", "bangalore urban district": "Bengaluru", "bengaluru urban district": "Bengaluru", gurgaon: "Gurugram", gurugram: "Gurugram", "gurgaon district": "Gurugram", "gurugram district": "Gurugram", "bengaluru rural": "Bengaluru", "mumbai suburban": "Mumbai", "mumbai metropolitan region": "Mumbai", "delhi ncr": "Delhi", "new delhi district": "New Delhi", "hyderabad district": "Hyderabad", "chennai district": "Chennai", "kolkata district": "Kolkata", "pune district": "Pune", bombay: "Mumbai", "pune city": "Pune", madras: "Chennai", calcutta: "Kolkata",
  "new delhi": "New Delhi", delhi: "Delhi", "greater noida": "Greater Noida", noida: "Noida", "navi mumbai": "Navi Mumbai",
};
const COUNTRY_WORDS = new Set(["india", "united states", "usa", "us", "united states of america", "united kingdom", "uk", "england", "uae", "united arab emirates", "singapore", "canada", "australia", "germany", "france", "netherlands", "indonesia", "malaysia", "philippines", "vietnam", "thailand", "japan", "china", "saudi arabia", "ireland", "israel", "spain", "italy", "sweden", "switzerland", "brazil", "mexico", "south africa", "nigeria", "kenya", "egypt", "new zealand", "hong kong", "bangladesh", "sri lanka", "nepal", "pakistan", "qatar", "oman", "kuwait", "bahrain", "in", "ind", "sg", "au", "ca", "de", "fr", "nl", "id", "my", "ph", "jp", "cn", "sa", "ae", "gb", "nz", "hk", "ie", "il", "za", "br"]);

const PLACE_SUFFIX = /\s+(center|centre|coast|urban|rural|district|division|metropolitan region|metropolitan area|metro area|metro|area|region|east|west|north|south|central)$/i;

const tidyPlace = (v: string) => {
  let t = v.replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (CITY_ALIAS[t.toLowerCase()]) return CITY_ALIAS[t.toLowerCase()];
  for (let i = 0; i < 2 && PLACE_SUFFIX.test(t); i++) {
    const cut = t.replace(PLACE_SUFFIX, "").trim();
    if (!cut || STATE_NAME_SET.has(t.toLowerCase())) break;
    t = cut;
  }
  const alias = CITY_ALIAS[t.toLowerCase()];
  if (alias) return alias;
  return t === t.toUpperCase() || t === t.toLowerCase() ? t.toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase()) : t;
};

const isState = (p: string) => STATE_NAME_SET.has(p.toLowerCase());

const STATE_COUNTRIES = new Set(["india", "in", "ind", "united states", "united states of america", "usa", "us"]);

export function placeOf(location: unknown, country?: unknown): { city: string; state: string } {
  const flatText = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v ?? ""));
  const ctry = flatText(country).trim().toLowerCase();
  const isCountry = (p: string) => { const k = p.toLowerCase(); return k === ctry || COUNTRY_WORDS.has(k); };
  for (const seg of flatText(location).split(" · ")) {
    const parts = seg.split(",").map((x) => x.trim()).filter(Boolean);
    let popped = "";
    while (parts.length && isCountry(parts[parts.length - 1])) popped = parts.pop()!.toLowerCase();
    if (parts.length === 0) continue;
    const known = STATE_COUNTRIES.has(ctry) || STATE_COUNTRIES.has(popped) || parts.some(isState);
    if (!known) {
      if (parts.length === 1) return { city: tidyPlace(parts[0]), state: "" };
      return { city: tidyPlace(parts[parts.length - 2]), state: tidyPlace(parts[parts.length - 1]) };
    }
    if (parts.length === 1) return isState(parts[0]) ? { city: "", state: tidyPlace(parts[0]) } : { city: tidyPlace(parts[0]), state: "" };
    const last = parts[parts.length - 1];
    if (isState(last)) return { city: tidyPlace(parts[parts.length - 2]), state: tidyPlace(last) };
    const stateBefore = parts.slice(0, -1).reverse().find(isState);
    return { city: tidyPlace(last), state: stateBefore ? tidyPlace(stateBefore) : "" };
  }
  return { city: "", state: "" };
}

export function stateOf(text: string, country?: unknown): string {
  const t = String(text || "").trim();
  if (!t) return "";
  const ctry = String(country ?? "").trim().toLowerCase();
  if (isState(t)) return tidyPlace(t);
  return STATE_COUNTRIES.has(ctry) ? "" : tidyPlace(t);
}

export function placeSpellings(value: string): string[] {
  const k = value.toLowerCase();
  return [value, ...Object.entries(CITY_ALIAS).filter(([, v]) => v.toLowerCase() === k).map(([a]) => a)];
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

function cleanText(v: unknown): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, TEXT_CAP);
}

function cleanList(v: unknown, allowed?: readonly string[]): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of v) {
    const s = cleanText(x);
    if (!s) continue;
    if (allowed && !allowed.includes(s)) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= LIST_CAP) break;
  }
  return out.length ? out : undefined;
}

function cleanRange(v: unknown): NumRange | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  const num = (x: unknown) => {
    const n = typeof x === "string" ? Number(x) : x;
    return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  let min = num(r.min);
  let max = num(r.max);
  if (min != null && max != null && min > max) [min, max] = [max, min];
  if (min == null && max == null) return undefined;
  const out: NumRange = {};
  if (min != null) out.min = min;
  if (max != null) out.max = max;
  return out;
}

export function sanitizeFilters(input: unknown): AccountFilters {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const r = input as Record<string, unknown>;
  const f: AccountFilters = {};
  const q = cleanText(r.q);
  if (q) f.q = q;
  const loc = cleanText(r.location);
  if (loc) f.location = loc;
  const lists: [keyof AccountFilters, readonly string[] | undefined][] = [
    ["industry", undefined], ["country", undefined], ["city", undefined], ["state", undefined], ["category", undefined], ["businessModel", undefined], ["tech", undefined],
    ["size", SIZE_BUCKETS.map((b) => b.id)], ["revenue", REVENUE_BUCKETS.map((b) => b.id)], ["mau", bucketChoices("mau").map((b) => b.id)],
    ["stores", bucketChoices("stores").map((b) => b.id)], ["funding", FUNDING_STAGES.map((s) => s.id)], ["fit", FIT_BUCKETS.map((b) => b.id)],
  ];
  for (const [k, allowed] of lists) {
    const l = cleanList(r[k], allowed);
    if (l) (f as Record<string, unknown>)[k] = l;
  }
  for (const k of ["sizeRange", "revenueRange", "mauRange", "storesRange"] as const) {
    const rg = cleanRange(r[k]);
    if (rg) f[k] = rg;
  }
  if (r.hasLeads === "yes" || r.hasLeads === "no") f.hasLeads = r.hasLeads;
  return f;
}

export function parseFilters(raw: string | null | undefined): AccountFilters {
  if (!raw) return {};
  if (raw.length > 20000) return {};
  try {
    return sanitizeFilters(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function serializeFilters(f: AccountFilters): string {
  const clean = sanitizeFilters(f);
  return Object.keys(clean).length ? JSON.stringify(clean) : "";
}

export function countActive(f: AccountFilters): number {
  const c = sanitizeFilters(f);
  let n = 0;
  if (c.q) n++;
  if (c.location) n++;
  for (const k of ["industry", "country", "city", "state", "size", "revenue", "mau", "funding", "stores", "category", "businessModel", "tech", "fit"] as const) n += c[k]?.length || 0;
  for (const k of ["sizeRange", "revenueRange", "mauRange", "storesRange"] as const) if (c[k]) n++;
  if (c.hasLeads) n++;
  return n;
}

const MAG: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, mm: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12,
  l: 1e5, lac: 1e5, lakh: 1e5, lakhs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7,
};

const NUM_RE = /(\d+(?:\.\d+)?)\s*(thousand|million|billion|trillion|crores|crore|lakhs|lakh|lac|mn|mm|bn|tn|cr|k|m|b|t|l)?(?![a-z])/gi;

export function rangeOf(text: unknown, kind: NumKind): { lo: number; hi: number } | null {
  if (text == null) return null;
  const raw = Array.isArray(text) ? text.join(" ") : String(text);
  const s = raw.toLowerCase().replace(/(\d),(?=\d)/g, "$1").trim();
  if (!s) return null;
  if (kind === "stores" && /online[\s-]*only|no\s+(physical\s+)?stores?|^none$|^n\/?a$|d2c only|e-?commerce only/.test(s) && !/\d/.test(s)) return { lo: 0, hi: 0 };
  const nums: { n: number; unit: string | undefined; end: number; start: number }[] = [];
  for (const m of s.matchAll(NUM_RE)) {
    const unit = m[2]?.toLowerCase();
    if (kind === "employees" && unit && unit !== "k" && unit !== "thousand") {
      nums.push({ n: Number(m[1]), unit: undefined, start: m.index ?? 0, end: (m.index ?? 0) + m[1].length });
    } else {
      nums.push({ n: Number(m[1]), unit, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
    }
    if (nums.length >= 2) break;
  }
  if (!nums.length || !nums.every((x) => Number.isFinite(x.n))) return null;
  const val = (x: { n: number; unit: string | undefined }, fallback?: string) => x.n * (MAG[x.unit || fallback || ""] || 1);
  const first = nums[0];
  const before = s.slice(0, first.start);
  if (nums.length >= 2) {
    const between = s.slice(first.end, nums[1].start);
    if (/^\s*(-|–|—|to|~)\s*\$?\s*$/.test(between)) {
      const hi = val(nums[1]);
      const lo = val(first, first.unit ? undefined : nums[1].unit);
      return lo <= hi ? { lo, hi } : { lo: hi, hi: lo };
    }
  }
  const n = val(first);
  const after = s.slice(first.end, first.end + 3);
  if (/^\s*\+/.test(after) || /(over|more than|above|greater than|>)\s*\$?\s*$/.test(before)) return { lo: n, hi: Infinity };
  if (/(under|less than|below|upto|up to|<)\s*\$?\s*$/.test(before)) return { lo: 0, hi: n };
  return { lo: n, hi: n };
}

export function numericOf(text: unknown, kind: NumKind): number | null {
  const r = rangeOf(text, kind);
  if (!r) return null;
  if (!Number.isFinite(r.hi)) return r.lo;
  return (r.lo + r.hi) / 2;
}

export function bucketOf(n: number | null | undefined, kind: NumKind): string | null {
  if (n == null || !Number.isFinite(n) || n < 0) return WITH_NOT_FOUND.has(kind) ? NOT_FOUND.id : null;
  const list = BUCKETS[kind];
  if (INCLUSIVE[kind]) {
    const v = Math.round(n);
    for (const b of list) if (v <= b.hi) return b.id;
    return list[list.length - 1].id;
  }
  for (const b of list) if (n < b.hi) return b.id;
  return list[list.length - 1].id;
}

export function bucketOfText(text: unknown, kind: NumKind): string | null {
  return bucketOf(numericOf(text, kind), kind);
}

export function fundingStageOf(text: unknown): string | null {
  if (text == null) return null;
  const s = (Array.isArray(text) ? text.join(" ") : String(text)).toLowerCase();
  if (!s.trim()) return null;
  for (const id of FUNDING_PRIORITY) {
    const st = FUNDING_STAGES.find((x) => x.id === id);
    if (!st) continue;
    if (!new RegExp(st.include, "i").test(s)) continue;
    if (st.exclude && new RegExp(st.exclude, "i").test(s) && !new RegExp(st.include, "i").test(s.replace(new RegExp(st.exclude, "gi"), " "))) continue;
    return id;
  }
  return null;
}

export function splitList(v: unknown): string[] {
  if (v == null) return [];
  const parts = Array.isArray(v) ? v.flatMap((x) => String(x ?? "").split(/[,;|]/)) : String(v).split(/[,;|]/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const t = p.trim();
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

function rangeHits(r: { lo: number; hi: number } | null, want: NumRange): boolean {
  if (!r) return false;
  const min = want.min ?? 0;
  const max = want.max ?? Infinity;
  return r.hi >= min && r.lo <= max;
}

const NUM_FILTERS: { kind: NumKind; buckets: "size" | "revenue" | "mau" | "stores"; range: "sizeRange" | "revenueRange" | "mauRange" | "storesRange" }[] = [
  { kind: "employees", buckets: "size", range: "sizeRange" },
  { kind: "revenue", buckets: "revenue", range: "revenueRange" },
  { kind: "mau", buckets: "mau", range: "mauRange" },
  { kind: "stores", buckets: "stores", range: "storesRange" },
];

export function needsNodeFilter(f: AccountFilters): boolean {
  return !!(f.funding?.length || NUM_FILTERS.some((x) => f[x.buckets]?.length || f[x.range]));
}

export function nodeFilterKeys(f: AccountFilters): FieldKey[] {
  const keys: FieldKey[] = [];
  if (f.funding?.length) keys.push("funding_stage");
  for (const x of NUM_FILTERS) if (f[x.buckets]?.length || f[x.range]) keys.push(NUM_FIELD[x.kind]);
  return keys;
}

export function matchesNode(row: FacetRow, f: AccountFilters): boolean {
  if (f.funding?.length) {
    const st = fundingStageOf(row.funding_stage);
    if (!st || !f.funding.includes(st)) return false;
  }
  for (const x of NUM_FILTERS) {
    const ids = f[x.buckets];
    const rg = f[x.range];
    if (!ids?.length && !rg) continue;
    const text = row[NUM_FIELD[x.kind]];
    const okBucket = ids?.length ? ids.includes(bucketOfText(text, x.kind) || "") : false;
    const okRange = rg ? rangeHits(rangeOf(text, x.kind), rg) : false;
    if (!okBucket && !okRange) return false;
  }
  return true;
}

export type FilterRow = FacetRow & { name?: string; domain?: string; fit?: FitBucket | null; leads?: number };

const flat = (v: FacetRow[FieldKey]) => (Array.isArray(v) ? v.join(", ") : String(v ?? "")).trim().toLowerCase();

export function matchesFilters(row: FilterRow, input: AccountFilters): boolean {
  const f = sanitizeFilters(input);
  if (f.q) {
    const t = f.q.toLowerCase();
    if (!String(row.name || "").toLowerCase().includes(t) && !String(row.domain || "").toLowerCase().includes(t)) return false;
  }
  const exact: [keyof AccountFilters, FieldKey][] = [["industry", "industry"], ["country", "country"], ["category", "category"]];
  for (const [fk, key] of exact) {
    const vals = f[fk] as string[] | undefined;
    if (!vals?.length) continue;
    const v = flat(row[key]);
    if (!v || !vals.some((x) => x.toLowerCase() === v)) return false;
  }
  if (f.businessModel?.length) {
    const have = new Set(splitList(row.business_type).map((x) => x.toLowerCase()));
    if (!f.businessModel.some((x) => have.has(x.toLowerCase()))) return false;
  }
  if (f.location) {
    const t = f.location.toLowerCase();
    if (!flat(row.location).includes(t) && !flat(row.country).includes(t)) return false;
  }
  if (f.city?.length || f.state?.length) {
    const pl = placeOf(row.location, row.country);
    if (f.city?.length && !f.city.some((x) => x.toLowerCase() === pl.city.toLowerCase())) return false;
    if (f.state?.length && !f.state.some((x) => x.toLowerCase() === pl.state.toLowerCase())) return false;
  }
  if (f.tech?.length) {
    const have = new Set(splitList(row.technologies).map((x) => x.toLowerCase()));
    if (!f.tech.some((x) => have.has(x.toLowerCase()))) return false;
  }
  if (f.fit?.length && (!row.fit || !f.fit.includes(row.fit))) return false;
  if (f.hasLeads && ((row.leads || 0) > 0) !== (f.hasLeads === "yes")) return false;
  return matchesNode(row, f);
}

export type FilterQueryOpts = {
  valuePaths: (key: FieldKey) => string[];
  namePaths: string[];
  leadDomains?: string[];
  domainPath?: string;
  leadsCountPath?: string;
  fit?: { passedPath?: string; scorePath?: string; statusPath?: string };
};

type Q = Record<string, unknown>;

function anyPath(paths: string[], cond: unknown): Q {
  if (paths.length === 1) return { [paths[0]]: cond };
  return { $or: paths.map((p) => ({ [p]: cond })) };
}

function exactAny(values: string[]): RegExp {
  return new RegExp(`^\\s*(${values.map(escapeRegex).join("|")})\\s*$`, "i");
}

function listAny(values: string[]): RegExp {
  return new RegExp(`(^|[,;|])\\s*(${values.map(escapeRegex).join("|")})\\s*([,;|]|$)`, "i");
}

function fitQuery(buckets: FitBucket[], o: NonNullable<FilterQueryOpts["fit"]>): Q | null {
  const ors: Q[] = [];
  const { passedPath, scorePath, statusPath } = o;
  if (passedPath) {
    const sp = scorePath || "score";
    const notRel: Q[] = statusPath ? [{ [statusPath]: "not_relevant" }] : [];
    for (const b of buckets) {
      if (b === "strong") ors.push({ $and: [{ [passedPath]: true }, { $or: [{ [sp]: null }, { [sp]: { $gte: 60 } }] }] });
      if (b === "medium") ors.push({ $and: [{ $or: [{ [passedPath]: { $ne: true }, $or: [{ [sp]: { $gte: 40 } }, { [sp]: null }] }, { [passedPath]: true, [sp]: { $gte: 40, $lt: 60 } }] }, ...(statusPath ? [{ [statusPath]: { $ne: "not_relevant" } }] : [])] });
      if (b === "low") ors.push({ $or: [{ [sp]: { $lt: 40 } }, ...notRel] });
    }
  } else if (statusPath) {
    const sp = scorePath || "score";
    const lowScore = { [sp]: { $gt: 0, $lt: 40 } };
    for (const b of buckets) {
      if (b === "strong") ors.push({ [statusPath]: "relevant" });
      if (b === "medium") ors.push({ $and: [{ [statusPath]: { $nin: ["relevant", "not_relevant"] } }, { $nor: [lowScore] }] });
      if (b === "low") ors.push({ $or: [{ [statusPath]: "not_relevant" }, { $and: [{ [statusPath]: { $ne: "relevant" } }, lowScore] }] });
    }
  } else return null;
  if (!ors.length) return null;
  return ors.length === 1 ? ors[0] : { $or: ors };
}

export function accountFilterQuery(input: AccountFilters, opts: FilterQueryOpts): Q {
  const f = sanitizeFilters(input);
  const and: Q[] = [];
  const vp = opts.valuePaths;
  if (f.q && opts.namePaths.length) and.push(anyPath(opts.namePaths, { $regex: escapeRegex(f.q), $options: "i" }));
  const exact: [keyof AccountFilters, FieldKey][] = [["industry", "industry"], ["country", "country"], ["category", "category"]];
  for (const [fk, key] of exact) {
    const vals = f[fk] as string[] | undefined;
    const paths = vp(key);
    if (vals?.length && paths.length) and.push(anyPath(paths, { $regex: exactAny(vals) }));
  }
  if (f.businessModel?.length) {
    const paths = vp("business_type");
    if (paths.length) and.push(anyPath(paths, { $regex: listAny(f.businessModel) }));
  }
  if (f.location) {
    const paths = [...vp("location"), ...vp("country")];
    if (paths.length) and.push(anyPath(paths, { $regex: escapeRegex(f.location), $options: "i" }));
  }
  for (const k of ["city", "state"] as const) {
    const vals = f[k];
    const paths = vp("location");
    if (vals?.length && paths.length) and.push(anyPath(paths, { $regex: listAny(vals.flatMap(placeSpellings)) }));
  }
  if (f.tech?.length) {
    const paths = vp("technologies");
    if (paths.length) and.push(anyPath(paths, { $regex: listAny(f.tech) }));
  }
  if (f.funding?.length) {
    const paths = vp("funding_stage");
    const re = FUNDING_STAGES.filter((s) => f.funding?.includes(s.id)).map((s) => s.include).join("|");
    if (paths.length && re) and.push(anyPath(paths, { $regex: re, $options: "i" }));
  }
  for (const x of NUM_FILTERS) {
    if (!f[x.buckets]?.length && !f[x.range]) continue;
    const paths = vp(NUM_FIELD[x.kind]);
    if (paths.length) and.push(anyPath(paths, { $nin: [null, ""], $exists: true }));
  }
  if (f.fit?.length && opts.fit) {
    const fq = fitQuery(f.fit, opts.fit);
    if (fq) and.push(fq);
  }
  if (f.hasLeads) {
    const yes = f.hasLeads === "yes";
    if (opts.leadDomains && opts.domainPath) and.push({ [opts.domainPath]: yes ? { $in: opts.leadDomains } : { $nin: opts.leadDomains } });
    else if (opts.leadsCountPath) and.push(yes ? { [opts.leadsCountPath]: { $gt: 0 } } : { [opts.leadsCountPath]: { $not: { $gt: 0 } } });
  }
  if (!and.length) return {};
  return and.length === 1 ? and[0] : { $and: and };
}

export const ALL_FIELD_KEYS: FieldKey[] = ["industry", "country", "location", "category", "business_type", "technologies", "funding_stage", "employee_count", "annual_revenue", "mau", "store_count"];

export function projectionFor(valuePaths: (key: FieldKey) => string[], keys: FieldKey[] = ALL_FIELD_KEYS, extra: string[] = []): Record<string, 1> {
  const out: Record<string, 1> = {};
  for (const k of keys) for (const p of valuePaths(k)) out[p] = 1;
  for (const p of extra) out[p] = 1;
  return out;
}

export function getPath(doc: unknown, path: string): unknown {
  let cur: unknown = doc;
  for (const seg of path.split(".")) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

function present(v: unknown): boolean {
  if (v == null) return false;
  if (Array.isArray(v)) return v.some((x) => String(x ?? "").trim());
  return String(v).trim() !== "";
}

export function effectiveRow(doc: unknown, valuePaths: (key: FieldKey) => string[], keys: FieldKey[] = ALL_FIELD_KEYS): FacetRow {
  const row: FacetRow = {};
  for (const k of keys) {
    for (const p of valuePaths(k)) {
      const v = getPath(doc, p);
      if (!present(v)) continue;
      row[k] = Array.isArray(v) ? v.map((x) => String(x ?? "")) : String(v);
      break;
    }
  }
  return row;
}

function bump(m: Map<string, { value: string; count: number }>, raw: string) {
  const v = raw.trim();
  if (!v) return;
  const k = v.toLowerCase();
  const cur = m.get(k);
  if (cur) cur.count++;
  else m.set(k, { value: v, count: 1 });
}

function sorted(m: Map<string, FacetValue>, limit: number): FacetValue[] {
  return Array.from(m.values()).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)).slice(0, limit);
}

function ordered(m: Map<string, FacetValue>, ids: string[]): FacetValue[] {
  return ids.map((id) => ({ value: id, count: m.get(id)?.count || 0 }));
}

export const FACET_KEYS: FacetKey[] = ["industry", "country", "city", "state", "category", "businessModel", "tech", "funding", "size", "revenue", "mau", "stores"];

export function facetsFrom(rows: FacetRow[], keys: FacetKey[] = FACET_KEYS, limit = 200): FacetCounts {
  const want = new Set(keys);
  const maps: Record<FacetKey, Map<string, FacetValue>> = {
    industry: new Map(), country: new Map(), city: new Map(), state: new Map(), category: new Map(), businessModel: new Map(), tech: new Map(),
    funding: new Map(), size: new Map(), revenue: new Map(), mau: new Map(), stores: new Map(),
  };
  const one = (v: FacetRow[FieldKey]) => (Array.isArray(v) ? v.join(", ") : v || "");
  for (const r of rows) {
    if (want.has("industry")) bump(maps.industry, one(r.industry));
    if (want.has("country")) bump(maps.country, one(r.country));
    if (want.has("city") || want.has("state")) {
      const pl = placeOf(r.location, r.country);
      if (want.has("city")) bump(maps.city, pl.city);
      if (want.has("state")) bump(maps.state, pl.state);
    }
    if (want.has("category")) bump(maps.category, one(r.category));
    if (want.has("businessModel")) for (const m of splitList(r.business_type)) bump(maps.businessModel, m);
    if (want.has("tech")) for (const t of splitList(r.technologies)) bump(maps.tech, t);
    if (want.has("funding")) { const s = fundingStageOf(r.funding_stage); if (s) bump(maps.funding, s); }
    for (const x of NUM_FILTERS) {
      if (!want.has(x.buckets)) continue;
      const b = bucketOfText(r[NUM_FIELD[x.kind]], x.kind);
      if (b) bump(maps[x.buckets], b);
    }
  }
  const out: FacetCounts = {};
  for (const k of keys) {
    if (k === "size") out.size = ordered(maps.size, SIZE_BUCKETS.map((b) => b.id));
    else if (k === "revenue") out.revenue = ordered(maps.revenue, REVENUE_BUCKETS.map((b) => b.id));
    else if (k === "mau") out.mau = ordered(maps.mau, bucketChoices("mau").map((b) => b.id));
    else if (k === "stores") out.stores = ordered(maps.stores, bucketChoices("stores").map((b) => b.id));
    else if (k === "funding") out.funding = ordered(maps.funding, FUNDING_STAGES.map((s) => s.id));
    else out[k] = sorted(maps[k], limit);
  }
  return out;
}

export function formatCompact(n: number | undefined, kind: NumKind): string {
  if (n == null || !Number.isFinite(n)) return "";
  const money = kind === "revenue" ? "$" : "";
  const abs = Math.abs(n);
  const fmt = (v: number, s: string) => `${money}${Number.isInteger(v) ? v : v.toFixed(1).replace(/\.0$/, "")}${s}`;
  if (abs >= 1e9) return fmt(n / 1e9, "B");
  if (abs >= 1e6) return fmt(n / 1e6, "M");
  if (abs >= 1e4 || (kind !== "employees" && kind !== "stores" && abs >= 1e3)) return fmt(n / 1e3, "K");
  return `${money}${n.toLocaleString("en-US")}`;
}

export type FilterChip = { id: string; label: string; remove: () => AccountFilters };

const RANGE_KIND: Record<"sizeRange" | "revenueRange" | "mauRange" | "storesRange", { kind: NumKind; name: string }> = {
  sizeRange: { kind: "employees", name: "Employees" },
  revenueRange: { kind: "revenue", name: "Revenue" },
  mauRange: { kind: "mau", name: "Website traffic" },
  storesRange: { kind: "stores", name: "Stores" },
};

export function rangeLabel(r: NumRange, kind: NumKind): string {
  const a = formatCompact(r.min, kind);
  const b = formatCompact(r.max, kind);
  if (a && b) return `${a} - ${b}`;
  if (a) return `${a}+`;
  return `up to ${b}`;
}

export function chipsFor(input: AccountFilters): FilterChip[] {
  const f = sanitizeFilters(input);
  const chips: FilterChip[] = [];
  const without = (k: keyof AccountFilters) => () => { const n = { ...f }; delete n[k]; return n; };
  const dropOne = (k: keyof AccountFilters, v: string) => () => {
    const list = ((f[k] as string[] | undefined) || []).filter((x) => x !== v);
    const n = { ...f } as Record<string, unknown>;
    if (list.length) n[k] = list; else delete n[k];
    return n as AccountFilters;
  };
  const label = (list: { id: string; label: string }[], id: string) => list.find((x) => x.id === id)?.label || id;
  if (f.q) chips.push({ id: "q", label: `Name: ${f.q}`, remove: without("q") });
  for (const v of f.industry || []) chips.push({ id: `industry:${v}`, label: `Industry: ${v}`, remove: dropOne("industry", v) });
  for (const v of f.country || []) chips.push({ id: `country:${v}`, label: `Country: ${v}`, remove: dropOne("country", v) });
  for (const v of f.city || []) chips.push({ id: `city:${v}`, label: `City: ${v}`, remove: dropOne("city", v) });
  for (const v of f.state || []) chips.push({ id: `state:${v}`, label: `State: ${v}`, remove: dropOne("state", v) });
  if (f.location) chips.push({ id: "location", label: `Location: ${f.location}`, remove: without("location") });
  for (const v of f.size || []) chips.push({ id: `size:${v}`, label: `Employees: ${label(SIZE_BUCKETS, v)}`, remove: dropOne("size", v) });
  for (const v of f.revenue || []) chips.push({ id: `revenue:${v}`, label: `Revenue: ${label(REVENUE_BUCKETS, v)}`, remove: dropOne("revenue", v) });
  for (const v of f.mau || []) chips.push({ id: `mau:${v}`, label: `Website traffic: ${label(bucketChoices("mau"), v)}`, remove: dropOne("mau", v) });
  for (const v of f.funding || []) chips.push({ id: `funding:${v}`, label: `Funding: ${label(FUNDING_STAGES, v)}`, remove: dropOne("funding", v) });
  for (const v of f.stores || []) chips.push({ id: `stores:${v}`, label: `Stores: ${label(bucketChoices("stores"), v)}`, remove: dropOne("stores", v) });
  for (const k of ["sizeRange", "revenueRange", "mauRange", "storesRange"] as const) {
    const r = f[k];
    if (r) chips.push({ id: k, label: `${RANGE_KIND[k].name}: ${rangeLabel(r, RANGE_KIND[k].kind)}`, remove: without(k) });
  }
  for (const v of f.category || []) chips.push({ id: `category:${v}`, label: `Category: ${v}`, remove: dropOne("category", v) });
  for (const v of f.businessModel || []) chips.push({ id: `businessModel:${v}`, label: `Model: ${v}`, remove: dropOne("businessModel", v) });
  for (const v of f.tech || []) chips.push({ id: `tech:${v}`, label: `Tech: ${v}`, remove: dropOne("tech", v) });
  for (const v of f.fit || []) chips.push({ id: `fit:${v}`, label: `Fit: ${label(FIT_BUCKETS, v)}`, remove: dropOne("fit", v) });
  if (f.hasLeads) chips.push({ id: "hasLeads", label: f.hasLeads === "yes" ? "Has leads" : "No leads", remove: without("hasLeads") });
  return chips;
}

const FACET_OWN: Record<FacetKey, Array<keyof AccountFilters>> = {
  industry: ["industry"], country: ["country"], city: ["city"], state: ["state"], category: ["category"], businessModel: ["businessModel"], tech: ["tech"], funding: ["funding"],
  size: ["size", "sizeRange"], revenue: ["revenue", "revenueRange"], mau: ["mau", "mauRange"], stores: ["stores", "storesRange"],
};

export const FACET_FILTER_KEYS: Array<keyof AccountFilters> = Array.from(new Set(Object.values(FACET_OWN).flat()));

export function withoutKeys(f: AccountFilters, keys: Array<keyof AccountFilters>): AccountFilters {
  const next: AccountFilters = { ...f };
  for (const k of keys) delete next[k];
  return next;
}

export function onlyKeys(f: AccountFilters, keys: Array<keyof AccountFilters>): AccountFilters {
  const next: AccountFilters = {};
  for (const k of keys) if (f[k] !== undefined) (next as Record<string, unknown>)[k] = f[k];
  return next;
}

export function facetsExcludingSelf(rows: FilterRow[], f: AccountFilters, keys: FacetKey[] = FACET_KEYS, limit = 200): FacetCounts {
  const out: FacetCounts = {};
  for (const key of keys) {
    const others = withoutKeys(f, FACET_OWN[key]);
    const pool = countActive(others) ? rows.filter((r) => matchesFilters(r, others)) : rows;
    out[key] = facetsFrom(pool, [key], limit)[key];
  }
  return out;
}
