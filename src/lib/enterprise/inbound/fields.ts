export type FieldType = "text" | "number" | "email" | "select";

export type LeadField = { key: string; label: string; type: FieldType; options?: string[]; hint?: string };

export const SENIORITY = ["C-Level", "Founder", "VP", "Head", "Director", "Manager", "Individual Contributor"];
export const REGIONS = ["North India", "South India", "East India", "West India", "Central India", "North America", "Europe", "ANZ", "Middle East", "Southeast Asia", "Rest of World"];

export const LEAD_FIELDS: LeadField[] = [
  { key: "name", label: "Lead name", type: "text" },
  { key: "email", label: "Email", type: "email" },
  { key: "phone", label: "Phone", type: "text" },
  { key: "linkedin", label: "LinkedIn URL", type: "text" },
  { key: "company", label: "Company", type: "text" },
  { key: "domain", label: "Company domain", type: "text", hint: "Taken from the website field, or the email domain" },
  { key: "title", label: "Job title", type: "text" },
  { key: "seniority", label: "Job seniority", type: "select", options: SENIORITY, hint: "Worked out from the job title" },
  { key: "employees", label: "Company size (employees)", type: "number" },
  { key: "industry", label: "Industry", type: "text" },
  { key: "revenue", label: "Annual revenue (USD)", type: "number" },
  { key: "country", label: "Country", type: "text" },
  { key: "state", label: "State / province", type: "text" },
  { key: "region", label: "Region", type: "select", options: REGIONS, hint: "From the form, or worked out from country and state" },
  { key: "source", label: "Lead source", type: "text", hint: "The connected form that sent the lead" },
  { key: "message", label: "Message", type: "text" },
];

export const FIELD_BY_KEY = new Map(LEAD_FIELDS.map((f) => [f.key, f]));

export type Operator = "eq" | "neq" | "contains" | "not_contains" | "gt" | "lt" | "empty" | "not_empty" | "in";

export const OPERATORS: Array<{ key: Operator; label: string; types: FieldType[]; needsValue: boolean }> = [
  { key: "eq", label: "equals", types: ["text", "email", "select", "number"], needsValue: true },
  { key: "neq", label: "does not equal", types: ["text", "email", "select", "number"], needsValue: true },
  { key: "in", label: "is any of", types: ["select", "text"], needsValue: true },
  { key: "contains", label: "contains", types: ["text", "email"], needsValue: true },
  { key: "not_contains", label: "does not contain", types: ["text", "email"], needsValue: true },
  { key: "gt", label: "is greater than", types: ["number"], needsValue: true },
  { key: "lt", label: "is less than", types: ["number"], needsValue: true },
  { key: "empty", label: "is empty", types: ["text", "email", "select", "number"], needsValue: false },
  { key: "not_empty", label: "is not empty", types: ["text", "email", "select", "number"], needsValue: false },
];

export const OP_BY_KEY = new Map(OPERATORS.map((o) => [o.key, o]));

export function operatorsFor(field: string): typeof OPERATORS {
  const t = FIELD_BY_KEY.get(field)?.type || "text";
  return OPERATORS.filter((o) => o.types.includes(t));
}

export type Condition = { id: string; field: string; op: Operator; value: string; weight?: number; required?: boolean };
export type Group = { id: string; logic: "AND" | "OR"; items: Array<Condition | Group> };

export const isGroup = (x: Condition | Group): x is Group => Array.isArray((x as Group).items);

export type Lead = Record<string, string>;

export type CondResult = { id: string; label: string; passed: boolean; missing: boolean; detail: string; weight: number; required: boolean };

export function describe(c: Condition): string {
  const f = FIELD_BY_KEY.get(c.field)?.label || c.field;
  const o = OP_BY_KEY.get(c.op);
  if (!o) return f;
  if (!o.needsValue) return `${f} ${o.label}`;
  const v = c.op === "in" ? c.value.split(",").map((s) => s.trim()).filter(Boolean).join(", ") : c.value;
  return `${f} ${o.label} ${v}`;
}

export function describeGroup(g: Group): string {
  const parts = g.items.map((x) => (isGroup(x) ? `(${describeGroup(x)})` : describe(x)));
  return parts.join(` ${g.logic} `);
}

const num = (v: string) => {
  const n = Number(String(v || "").replace(/[, $₹]/g, "").replace(/k$/i, "000").replace(/m$/i, "000000"));
  return Number.isFinite(n) ? n : NaN;
};

export function evalCondition(c: Condition, lead: Lead): CondResult {
  const label = describe(c);
  const raw = String(lead[c.field] ?? "").trim();
  const base = { id: c.id, label, weight: Math.max(0, Number(c.weight) || 0), required: !!c.required };
  if (c.op === "empty") return { ...base, passed: raw === "", missing: false, detail: raw ? `Has "${raw}"` : "Empty" };
  if (c.op === "not_empty") return { ...base, passed: raw !== "", missing: raw === "", detail: raw ? `"${raw}"` : "No value on the lead" };
  if (raw === "") return { ...base, passed: false, missing: true, detail: `No ${FIELD_BY_KEY.get(c.field)?.label.toLowerCase() || c.field} on the lead` };
  const a = raw.toLowerCase();
  const b = String(c.value || "").trim().toLowerCase();
  let passed = false;
  switch (c.op) {
    case "eq": passed = FIELD_BY_KEY.get(c.field)?.type === "number" ? num(raw) === num(b) : a === b; break;
    case "neq": passed = FIELD_BY_KEY.get(c.field)?.type === "number" ? num(raw) !== num(b) : a !== b; break;
    case "contains": passed = b.split(",").map((s) => s.trim()).filter(Boolean).some((t) => a.includes(t)); break;
    case "not_contains": passed = !b.split(",").map((s) => s.trim()).filter(Boolean).some((t) => a.includes(t)); break;
    case "in": passed = b.split(",").map((s) => s.trim()).filter(Boolean).includes(a); break;
    case "gt": { const x = num(raw); passed = Number.isFinite(x) && x > num(b); if (!Number.isFinite(x)) return { ...base, passed: false, missing: true, detail: `"${raw}" is not a number` }; break; }
    case "lt": { const x = num(raw); passed = Number.isFinite(x) && x < num(b); if (!Number.isFinite(x)) return { ...base, passed: false, missing: true, detail: `"${raw}" is not a number` }; break; }
  }
  return { ...base, passed, missing: false, detail: `Lead has "${raw}"` };
}

export function evalGroup(g: Group, lead: Lead, out: CondResult[] = []): { passed: boolean; results: CondResult[] } {
  const own = g.items.map((x) => (isGroup(x) ? evalGroup(x, lead, out).passed : (() => { const r = evalCondition(x, lead); out.push(r); return r.passed; })()));
  const passed = own.length === 0 ? true : g.logic === "OR" ? own.some(Boolean) : own.every(Boolean);
  return { passed, results: out };
}

export function validateGroup(g: Group, path = "Criteria"): string[] {
  const errs: string[] = [];
  if (!g.items.length) errs.push(`${path}: a group needs at least one condition.`);
  for (const x of g.items) {
    if (isGroup(x)) { errs.push(...validateGroup(x, `${path} › group`)); continue; }
    if (!FIELD_BY_KEY.has(x.field)) errs.push(`${path}: pick a field for every condition.`);
    const o = OP_BY_KEY.get(x.op);
    if (!o) { errs.push(`${path}: pick an operator for "${FIELD_BY_KEY.get(x.field)?.label || x.field}".`); continue; }
    if (!o.types.includes(FIELD_BY_KEY.get(x.field)?.type || "text")) errs.push(`${path}: "${o.label}" can't be used with ${FIELD_BY_KEY.get(x.field)?.label}.`);
    if (o.needsValue && !String(x.value || "").trim()) errs.push(`${path}: "${describe(x)}" needs a value.`);
    if (o.needsValue && (x.op === "gt" || x.op === "lt" || FIELD_BY_KEY.get(x.field)?.type === "number") && !Number.isFinite(num(x.value)) && x.op !== "in") errs.push(`${path}: "${describe(x)}" needs a number.`);
  }
  return errs;
}

const NORTH = ["delhi", "new delhi", "haryana", "punjab", "himachal pradesh", "uttarakhand", "uttar pradesh", "jammu and kashmir", "jammu & kashmir", "ladakh", "chandigarh", "rajasthan", "noida", "gurgaon", "gurugram", "lucknow", "jaipur"];
const SOUTH = ["karnataka", "tamil nadu", "kerala", "andhra pradesh", "telangana", "puducherry", "pondicherry", "bangalore", "bengaluru", "chennai", "hyderabad", "kochi", "coimbatore"];
const EAST = ["west bengal", "odisha", "orissa", "bihar", "jharkhand", "assam", "sikkim", "meghalaya", "tripura", "manipur", "mizoram", "nagaland", "arunachal pradesh", "kolkata", "bhubaneswar", "patna"];
const WEST = ["maharashtra", "gujarat", "goa", "mumbai", "pune", "ahmedabad", "surat", "dadra and nagar haveli", "daman and diu"];
const CENTRAL = ["madhya pradesh", "chhattisgarh", "bhopal", "indore", "raipur"];
const EUROPE = ["united kingdom", "uk", "england", "germany", "france", "spain", "italy", "netherlands", "ireland", "sweden", "norway", "denmark", "finland", "poland", "switzerland", "austria", "belgium", "portugal"];
const MIDDLE_EAST = ["united arab emirates", "uae", "saudi arabia", "qatar", "kuwait", "oman", "bahrain", "israel"];
const SEA = ["singapore", "malaysia", "indonesia", "thailand", "vietnam", "philippines"];

export function deriveRegion(country: string, state: string): string {
  const c = country.trim().toLowerCase();
  const s = state.trim().toLowerCase();
  if (!c && !s) return "";
  const indian = c === "india" || c === "in" || (!c && [...NORTH, ...SOUTH, ...EAST, ...WEST, ...CENTRAL].includes(s));
  if (indian) {
    if (NORTH.includes(s)) return "North India";
    if (SOUTH.includes(s)) return "South India";
    if (EAST.includes(s)) return "East India";
    if (WEST.includes(s)) return "West India";
    if (CENTRAL.includes(s)) return "Central India";
    return "";
  }
  if (["united states", "usa", "us", "canada", "mexico"].includes(c)) return "North America";
  if (["australia", "new zealand"].includes(c)) return "ANZ";
  if (EUROPE.includes(c)) return "Europe";
  if (MIDDLE_EAST.includes(c)) return "Middle East";
  if (SEA.includes(c)) return "Southeast Asia";
  return c ? "Rest of World" : "";
}

export function seniorityOf(title: string): string {
  const t = title.toLowerCase();
  if (!t) return "";
  if (/\b(ceo|cto|cfo|coo|cmo|cro|cio|ciso|chief)\b/.test(t)) return "C-Level";
  if (/founder/.test(t) || (/\bowner\b/.test(t) && !/(product|process|account|project|business process|data|service|content)\s+owner/.test(t))) return "Founder";
  if (/\b(vp|vice president|svp|evp|president)\b/.test(t)) return "VP";
  if (/\bhead\b/.test(t)) return "Head";
  if (/director/.test(t)) return "Director";
  if (/manager|lead\b/.test(t)) return "Manager";
  return "Individual Contributor";
}

export const SENSITIVE_FIELD = /pass(word)?|pwd|card|cvv|cvc|ccnum|expir|iban|account.?number|routing|ssn|social.?security|aadhaar|aadhar|pan.?(number|no)|otp|pin\b|secret|token|captcha|recaptcha/i;

export const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|live|icloud|aol|proton(mail)?|rediffmail|yandex|zoho|gmx|mail)\.[a-z.]+$/i;

export const HARVIN_TARGETS = LEAD_FIELDS.filter((f) => f.key !== "seniority" && f.key !== "source").map((f) => ({ key: f.key, label: f.label }));

export function guessTarget(field: string): string {
  const k = field.toLowerCase().replace(/[^a-z]/g, "");
  if (/^(fullname|name|yourname|contactname)$/.test(k)) return "name";
  if (/firstname|fname|givenname/.test(k)) return "first_name";
  if (/lastname|lname|surname|familyname/.test(k)) return "last_name";
  if (/email/.test(k)) return "email";
  if (/phone|mobile|tel|contactnumber/.test(k)) return "phone";
  if (/linkedin/.test(k)) return "linkedin";
  if (/website|domain|url/.test(k)) return "domain";
  if (/employee|headcount|companysize|teamsize|orgsize|^size$/.test(k)) return "employees";
  if (/revenue|turnover|arr$/.test(k)) return "revenue";
  if (/company|organi[sz]ation|business/.test(k)) return "company";
  if (/jobtitle|title|designation|role|position/.test(k)) return "title";
  if (/industry|sector|vertical/.test(k)) return "industry";
  if (/country/.test(k)) return "country";
  if (/state|province/.test(k)) return "state";
  if (/region|territory/.test(k)) return "region";
  if (/message|comment|notes|enquiry|inquiry|requirement/.test(k)) return "message";
  return "";
}
