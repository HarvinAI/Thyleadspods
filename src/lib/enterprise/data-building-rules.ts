export type RuleAttribute = "industry" | "location" | "company_size" | "revenue" | "mau" | "technology" | "business_model";
export type RuleCondition = "in" | "not_in" | "between" | "gt" | "lt" | "uses" | "uses_all" | "not_uses";
export type RulePriority = "required" | "preferred";
export type MissingBehaviour = "research" | "exclude" | "review" | "ignore";
export type FitStatus = "relevant" | "review" | "not_relevant";
export type Confidence = "High" | "Medium" | "Low";
export type TalState = "candidate" | "active" | "rejected" | "archived";
export type TalPriority = "high" | "medium" | "low";
export type BusinessModel = "B2B" | "B2C" | "B2B2C";

export type IcpRule = {
  id: string;
  attribute: RuleAttribute;
  condition: RuleCondition;
  values: string[];
  min: number | null;
  max: number | null;
  priority: RulePriority;
  missing: MissingBehaviour;
};

export type IcpBasics = {
  excludeLocations?: string[];
  name: string;
  description: string;
  industries: string[];
  locations: string[];
  sizeMin: number | null;
  sizeMax: number | null;
  revenueMin: number | null;
  revenueMax: number | null;
  technologies: string[];
  businessModel: string;
};

// Company Location: every chosen place is either included (HQ must be there) or excluded (HQ must not be there).
// `locations` holds the included places, `excludeLocations` the excluded ones. Profiles saved with the older
// single switch (locationMode: "exclude") had all their places excluded.
export function splitLocations(p: { locations?: unknown; excludeLocations?: unknown; locationMode?: unknown }): { locations: string[]; excludeLocations: string[] } {
  const list = (v: unknown) => Array.from(new Set((Array.isArray(v) ? v : []).map((x) => String(x ?? "").trim()).filter(Boolean)));
  let inc = list(p.locations), exc = list(p.excludeLocations);
  if (!exc.length && p.locationMode === "exclude") { exc = inc; inc = []; }
  const ex = new Set(exc.map((x) => x.toLowerCase()));
  inc = inc.filter((x) => !ex.has(x.toLowerCase()));
  return { locations: inc, excludeLocations: exc.filter((x) => !isAny(x)) };
}

// Workforce location: minimum share of staff in the chosen countries. 10% is the floor (our index keeps countries
// with 10%+ of staff); the user can raise it, e.g. 50% = "mostly an Indian team".
export const STAFF_PCT_FLOOR = 10;
export const STAFF_PCT_MAX = 90;
export const staffMinPct = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= STAFF_PCT_FLOOR) return STAFF_PCT_FLOOR;
  return Math.min(STAFF_PCT_MAX, Math.round(n / 5) * 5);
};

export type IcpProfileDto = IcpBasics & {
  id: string;
  staffLocations?: string[];
  staffMinPct?: number;
  titles: string[];
  customerProfile: string;
  fundingStages: string[];
  mauMin: number | null;
  mauMax: number | null;
  storesMin?: number | null;
  storesMax?: number | null;
  categories?: string[];
  status: "active" | "paused";
  rules: IcpRule[];
  createdBy: string;
  createdByName: string;
  createdAt: string | null;
  updatedAt: string | null;
  generatedAt: string | null;
  counts: { analysed: number; relevant: number; review: number; notRelevant: number; active: number };
};

export type AccountFacts = {
  industry: string;
  location: string;
  country: string;
  employees: number | null;
  revenue: number | null;
  mau: number | null;
  tech: string[];
  businessModel: string;
};

export type RuleOutcome = { ruleId: string; label: string; result: "pass" | "fail" | "missing"; detail: string };

export type FitResult = {
  score: number;
  confidence: Confidence;
  status: FitStatus;
  outcomes: RuleOutcome[];
  missing: string[];
};

export const ATTRIBUTE_LABEL: Record<RuleAttribute, string> = {
  industry: "Industry",
  location: "Location",
  company_size: "Company Size",
  revenue: "Annual Revenue",
  mau: "MAU",
  technology: "Technology",
  business_model: "Business Model",
};

export const ATTRIBUTE_ORDER: RuleAttribute[] = ["industry", "location", "company_size", "revenue", "mau", "technology", "business_model"];

export const CONDITIONS_FOR: Record<RuleAttribute, RuleCondition[]> = {
  industry: ["in", "not_in"],
  location: ["in", "not_in"],
  company_size: ["between", "gt", "lt"],
  revenue: ["between", "gt", "lt"],
  mau: ["gt", "lt", "between"],
  technology: ["uses", "uses_all", "not_uses"],
  business_model: ["in", "not_in"],
};

export const CONDITION_LABEL: Record<RuleCondition, string> = {
  in: "In",
  not_in: "Not in",
  between: "Between",
  gt: "Greater than",
  lt: "Less than",
  uses: "Uses",
  uses_all: "Uses all of",
  not_uses: "Does not use",
};

export const MISSING_LABEL: Record<MissingBehaviour, string> = {
  research: "Research and decide",
  exclude: "Exclude if missing",
  review: "Mark as Needs Review",
  ignore: "Do not disqualify",
};

export const STATUS_LABEL: Record<FitStatus, string> = { relevant: "Relevant", review: "Needs Review", not_relevant: "Not Relevant" };

export const BUSINESS_MODELS: BusinessModel[] = ["B2B", "B2C", "B2B2C"];

export function businessModels(raw: string | null | undefined): BusinessModel[] {
  const parts = String(raw || "").split(/[,|/]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  if (parts.includes("BOTH")) return ["B2B", "B2C"];
  return BUSINESS_MODELS.filter((m) => parts.includes(m));
}

export const isAny = (v: string) => /^(any|all|worldwide|global)$/i.test(String(v || "").trim());
export const withoutAny = (list: string[] | undefined) => (list || []).filter((x) => !isAny(x));

export const SIZE_STEPS = [1, 10, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 50000];
export const REVENUE_STEPS = [1e6, 5e6, 10e6, 25e6, 50e6, 100e6, 250e6, 500e6, 1e9, 5e9];
export const MAU_STEPS = [10_000, 50_000, 100_000, 500_000, 1_000_000, 5_000_000, 10_000_000];

export const TAL_LIMIT = 5000;

export function isNumeric(a: RuleAttribute): boolean {
  return a === "company_size" || a === "revenue" || a === "mau";
}

export function fmtCompact(n: number | null | undefined, money = false): string {
  if (n == null || !Number.isFinite(n)) return "";
  const p = money ? "$" : "";
  const trim = (v: number) => (Math.round(v * 10) / 10).toString().replace(/\.0$/, "");
  if (n >= 1e9) return `${p}${trim(n / 1e9)}B`;
  if (n >= 1e6) return `${p}${trim(n / 1e6)}M`;
  if (n >= 1e3 && money) return `${p}${trim(n / 1e3)}K`;
  return `${p}${Math.round(n).toLocaleString("en-US")}`;
}

export function fmtRuleValue(r: Pick<IcpRule, "attribute" | "condition" | "values" | "min" | "max">): string {
  if (!isNumeric(r.attribute)) return r.values.join(", ");
  const money = r.attribute === "revenue";
  if (r.condition === "between") return `${fmtCompact(r.min, money) || "Any"} – ${fmtCompact(r.max, money) || "Any"}`;
  if (r.condition === "gt") return fmtCompact(r.min, money);
  return fmtCompact(r.max, money);
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function newRule(attribute: RuleAttribute): IcpRule {
  return {
    id: uid(),
    attribute,
    condition: CONDITIONS_FOR[attribute][0],
    values: [],
    min: null,
    max: null,
    priority: attribute === "technology" || attribute === "revenue" ? "preferred" : "required",
    missing: attribute === "location" || attribute === "business_model" ? "exclude" : attribute === "technology" ? "ignore" : attribute === "revenue" ? "review" : "research",
  };
}

export function rulesFromBasics(b: IcpBasics): IcpRule[] {
  const out: IcpRule[] = [];
  const industries = withoutAny(b.industries), locations = withoutAny(b.locations), excluded = withoutAny(b.excludeLocations);
  if (industries.length) out.push({ ...newRule("industry"), values: industries });
  if (locations.length) out.push({ ...newRule("location"), values: locations });
  if (excluded.length) out.push({ ...newRule("location"), condition: "not_in", missing: "ignore", values: excluded });
  if (b.sizeMin != null || b.sizeMax != null) {
    const cond: RuleCondition = b.sizeMin != null && b.sizeMax != null ? "between" : b.sizeMin != null ? "gt" : "lt";
    out.push({ ...newRule("company_size"), condition: cond, min: b.sizeMin, max: b.sizeMax });
  }
  if (b.revenueMin != null || b.revenueMax != null) {
    const cond: RuleCondition = b.revenueMin != null && b.revenueMax != null ? "between" : b.revenueMin != null ? "gt" : "lt";
    out.push({ ...newRule("revenue"), condition: cond, min: b.revenueMin, max: b.revenueMax });
  }
  if (b.technologies.length) out.push({ ...newRule("technology"), values: b.technologies });
  const models = businessModels(b.businessModel);
  if (models.length && !(models.includes("B2B") && models.includes("B2C"))) {
    const values = Array.from(new Set(models.flatMap((m) => (m === "B2B2C" ? ["B2B2C", "B2B", "B2C"] : [m, "B2B2C"]))));
    out.push({ ...newRule("business_model"), values });
  }
  return out;
}

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function textMatches(fact: string, wanted: string): boolean {
  const f = norm(fact);
  const w = norm(wanted);
  if (!f || !w) return false;
  if (f === w || ` ${f} `.includes(` ${w} `) || ` ${w} `.includes(` ${f} `)) return true;
  const compact = (s: string) => s.replace(/\s+/g, "");
  return compact(w).length >= 4 && compact(f).includes(compact(w));
}

const COUNTRY_ALIASES: Record<string, string[]> = {
  "united states": ["usa", "us", "america", "united states of america"],
  "united kingdom": ["uk", "england", "britain", "great britain"],
  "united arab emirates": ["uae", "dubai", "abu dhabi"],
  india: ["bharat"],
};

function locationMatches(f: AccountFacts, wanted: string): boolean {
  const hay = [f.location, f.country].filter(Boolean);
  if (hay.some((h) => textMatches(h, wanted))) return true;
  const w = norm(wanted);
  for (const [canon, aliases] of Object.entries(COUNTRY_ALIASES)) {
    const group = [canon, ...aliases];
    if (!group.includes(w)) continue;
    return hay.some((h) => group.some((g) => norm(h) === g || ` ${norm(h)} `.includes(` ${g} `)));
  }
  return false;
}

function inRange(n: number, r: IcpRule): boolean {
  if (r.condition === "gt") return r.min == null || n >= r.min;
  if (r.condition === "lt") return r.max == null || n <= r.max;
  return (r.min == null || n >= r.min) && (r.max == null || n <= r.max);
}

function evaluate(r: IcpRule, f: AccountFacts): RuleOutcome {
  const label = ATTRIBUTE_LABEL[r.attribute];
  const want = fmtRuleValue(r);
  const missing = (detail: string): RuleOutcome => ({ ruleId: r.id, label, result: "missing", detail });
  switch (r.attribute) {
    case "industry": {
      if (!f.industry) return missing(`${label} unknown`);
      const hit = r.values.some((v) => textMatches(f.industry, v));
      const pass = r.condition === "not_in" ? !hit : hit;
      return { ruleId: r.id, label, result: pass ? "pass" : "fail", detail: pass ? `${label}: ${f.industry}` : `${label} ${f.industry} is ${r.condition === "not_in" ? "excluded" : `not in ${want}`}` };
    }
    case "location": {
      if (!f.location && !f.country) return missing(`${label} unknown`);
      const hit = r.values.some((v) => locationMatches(f, v));
      const pass = r.condition === "not_in" ? !hit : hit;
      const where = f.location || f.country;
      return { ruleId: r.id, label, result: pass ? "pass" : "fail", detail: pass ? `Based in ${where}` : `Based in ${where}, outside ${want}` };
    }
    case "company_size": {
      if (f.employees == null) return missing("Employee count");
      const pass = inRange(f.employees, r);
      return { ruleId: r.id, label, result: pass ? "pass" : "fail", detail: pass ? `${fmtCompact(f.employees)} employees` : `${fmtCompact(f.employees)} employees, wanted ${want}` };
    }
    case "revenue": {
      if (f.revenue == null) return missing("Revenue");
      const pass = inRange(f.revenue, r);
      return { ruleId: r.id, label, result: pass ? "pass" : "fail", detail: pass ? `Revenue ${fmtCompact(f.revenue, true)}` : `Revenue ${fmtCompact(f.revenue, true)}, wanted ${want}` };
    }
    case "mau": {
      if (f.mau == null) return missing("MAU");
      const pass = inRange(f.mau, r);
      return { ruleId: r.id, label, result: pass ? "pass" : "fail", detail: pass ? `MAU ${fmtCompact(f.mau)}` : `MAU ${fmtCompact(f.mau)}, wanted ${want}` };
    }
    case "technology": {
      if (f.tech.length === 0) return missing("Technology");
      const used = r.values.filter((v) => f.tech.some((t) => textMatches(t, v)));
      const pass = r.condition === "not_uses" ? used.length === 0 : r.condition === "uses_all" ? used.length === r.values.length : used.length > 0;
      return { ruleId: r.id, label, result: pass ? "pass" : "fail", detail: pass ? (used.length ? `Uses ${used.join(", ")}` : `Does not use ${want}`) : r.condition === "not_uses" ? `Uses ${used.join(", ")}` : `Does not use ${want}` };
    }
    case "business_model": {
      if (!f.businessModel) return missing("Business model");
      const hit = r.values.some((v) => norm(v) === norm(f.businessModel));
      const pass = r.condition === "not_in" ? !hit : hit;
      return { ruleId: r.id, label, result: pass ? "pass" : "fail", detail: pass ? `${f.businessModel} business` : `${f.businessModel} business, wanted ${want}` };
    }
  }
}

export function scoreAccount(rules: IcpRule[], f: AccountFacts): FitResult {
  const usable = rules.filter((r) => (isNumeric(r.attribute) ? r.min != null || r.max != null : r.values.length > 0));
  if (usable.length === 0) return { score: 0, confidence: "Low", status: "review", outcomes: [], missing: [] };
  let got = 0, possible = 0, known = 0;
  let hardFail = false, needsReview = false;
  const outcomes: RuleOutcome[] = [];
  const missing: string[] = [];
  for (const r of usable) {
    const o = evaluate(r, f);
    outcomes.push(o);
    const w = r.priority === "required" ? 3 : 1;
    if (o.result === "pass") { got += w; possible += w; known += 1; continue; }
    if (o.result === "fail") { possible += w; known += 1; if (r.priority === "required") hardFail = true; continue; }
    missing.push(o.detail.replace(/ unknown$/, ""));
    if (r.missing === "exclude") { possible += w; hardFail = true; }
    else if (r.missing === "research") { got += w * 0.5; possible += w; needsReview = true; }
    else if (r.missing === "review") { needsReview = true; }
  }
  const raw = possible > 0 ? Math.round((got / possible) * 100) : 0;
  const score = hardFail ? Math.min(raw, 45) : raw;
  const coverage = known / usable.length;
  const confidence: Confidence = coverage >= 0.85 ? "High" : coverage >= 0.6 ? "Medium" : "Low";
  const status: FitStatus = hardFail ? "not_relevant" : needsReview || score < 70 ? "review" : "relevant";
  return { score, confidence, status, outcomes, missing };
}

export function priorityFor(score: number): TalPriority {
  return score >= 85 ? "high" : score >= 70 ? "medium" : "low";
}

export function parseAmount(raw: string, money: boolean): number | null {
  const s = String(raw || "").toLowerCase().replace(/,/g, "").trim();
  if (!s) return null;
  const inr = /₹|inr|\brs\.?\b|crore|\bcr\b|lakh|lac/.test(s);
  const re = /(\d+(?:\.\d+)?)\s*(k|thousand|m|mn|mm|million|b|bn|billion|cr|crore|crores|l|lakh|lakhs|lac)?\b/g;
  const vals: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) && vals.length < 2) {
    let n = Number(m[1]);
    const u = m[2] || "";
    if (u === "k" || u === "thousand") n *= 1e3;
    else if (u === "m" || u === "mn" || u === "mm" || u === "million") n *= 1e6;
    else if (u === "b" || u === "bn" || u === "billion") n *= 1e9;
    else if (u.startsWith("cr")) n *= 1e7;
    else if (u === "l" || u.startsWith("lakh") || u === "lac") n *= 1e5;
    if (Number.isFinite(n)) vals.push(n);
  }
  if (vals.length === 0) return null;
  let v = vals.length === 2 ? (vals[0] + vals[1]) / 2 : vals[0];
  if (/\+|above|over|more than/.test(s) && vals.length === 1) v = vals[0] * 1.2;
  if (money && inr) v *= 0.012;
  return v > 0 ? Math.round(v) : null;
}

export function normalizeBusinessModel(raw: string): string {
  const s = String(raw || "").toLowerCase().replace(/\s+/g, "");
  if (!s) return "";
  if (s.includes("b2b2c")) return "B2B2C";
  const b2b = s.includes("b2b") || s.includes("enterprise") || s.includes("business");
  const b2c = s.includes("b2c") || s.includes("consumer") || s.includes("d2c");
  if (b2b && b2c) return "B2B2C";
  if (b2b) return "B2B";
  if (b2c) return "B2C";
  return "";
}

export type SellsTo = "B2B" | "B2C" | "B2B2C";
export const SELLS_TO: Array<{ value: SellsTo; label: string; hint: string }> = [
  { value: "B2B", label: "B2B", hint: "Companies that sell to other businesses" },
  { value: "B2C", label: "B2C", hint: "Companies that sell to consumers" },
  { value: "B2B2C", label: "B2B2C", hint: "Companies that reach consumers through business partners" },
];
const SELLS_ORDER: SellsTo[] = ["B2B", "B2C", "B2B2C"];

export function sellsToList(raw: unknown): SellsTo[] {
  const parts = String(raw || "").split(/[,|/\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  const out = new Set<SellsTo>();
  for (const p of parts) {
    if (p === "BOTH") { out.add("B2B"); out.add("B2C"); out.add("B2B2C"); }
    else if (p === "B2B" || p === "B2C" || p === "B2B2C") out.add(p);
  }
  return SELLS_ORDER.filter((x) => out.has(x));
}

export function sellsToOf(raw: unknown): string {
  return sellsToList(raw).join(",");
}

export type BuyerModel = SellsTo | "";

export function buyerModelOf(raw: unknown): BuyerModel {
  const s = String(raw || "").trim().toUpperCase();
  if (!s || /UNKNOWN|NULL|N\/A/.test(s)) return "";
  if (s.includes("B2B2C") || s === "BOTH" || (s.includes("B2B") && s.includes("B2C"))) return "B2B2C";
  if (s.includes("B2C") || s.includes("CONSUMER")) return "B2C";
  if (s.includes("B2B") || s.includes("BUSINESS")) return "B2B";
  return "";
}

export function sellsToMismatch(sellsTo: unknown, model: BuyerModel): boolean {
  const list = sellsToList(sellsTo);
  if (list.length === 0 || list.length === SELLS_ORDER.length || !model) return false;
  return !list.includes(model);
}

const SELLS_DESC: Record<SellsTo, string> = {
  B2B: "B2B companies (their customers are other businesses: SaaS, IT services, payment gateways, B2B marketplaces, agencies, wholesalers)",
  B2C: "B2C companies (their customers are consumers: consumer apps, payment wallets, consumer fintech, D2C brands, e-commerce stores, food delivery, gaming, media)",
  B2B2C: "B2B2C companies (they reach consumers through business partners, e.g. embedded insurance, white-label lending, loyalty platforms)",
};

export function sellsToSentence(sellsTo: unknown): string {
  const list = sellsToList(sellsTo);
  if (list.length === 0 || list.length === SELLS_ORDER.length) return "";
  const others = SELLS_ORDER.filter((x) => !list.includes(x));
  return `We only sell to ${list.map((x) => SELLS_DESC[x]).join(" and ")}. ${others.map((x) => SELLS_DESC[x]).join(" and ")} are not a fit and must score below 40, however well they match on industry or size`;
}
