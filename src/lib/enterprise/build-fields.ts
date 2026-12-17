import { CREDIT_RATES } from "@/lib/enterprise/pricing";

export type BuildField = { key: string; label: string; required?: boolean; enrichable?: boolean; optional?: boolean; profile?: boolean; premium?: boolean; aliases: string[] };

export const ACCOUNT_FIELDS: BuildField[] = [
  { key: "company_name", label: "Company Name", aliases: ["company", "company name", "name", "account", "account name", "organisation", "organization"] },
  { key: "domain", label: "Domain", required: true, aliases: ["domain", "website", "url", "site", "company domain", "company website", "web"] },
  { key: "industry", label: "Industry", enrichable: true, aliases: ["industry", "sector", "vertical"] },
  { key: "category", label: "Category", enrichable: true, optional: true, premium: true, aliases: ["category", "segment", "category or segment", "sub category", "subcategory"] },
  { key: "business_type", label: "Business Model", enrichable: true, optional: true, premium: true, aliases: ["business model", "business type", "b2b b2c", "model", "type"] },
  { key: "employee_count", label: "Employee Count", enrichable: true, aliases: ["employees", "employee count", "headcount", "company size", "size", "no of employees", "employee size"] },
  { key: "annual_revenue", label: "Annual Revenue", enrichable: true, optional: true, premium: true, aliases: ["revenue", "annual revenue", "turnover", "arr"] },
  { key: "location", label: "Headquarters", enrichable: true, aliases: ["location", "headquarters", "hq", "city", "address", "hq location"] },
  { key: "country", label: "Country", enrichable: true, aliases: ["country", "geo", "geography", "region"] },
  { key: "company_linkedin_url", label: "Company LinkedIn URL", enrichable: true, aliases: ["company linkedin", "linkedin", "company linkedin url", "linkedin url", "linkedin page"] },
  { key: "technologies", label: "Technologies", enrichable: true, optional: true, premium: true, aliases: ["technologies", "tech stack", "tech", "tools"] },
  { key: "funding_stage", label: "Funding Stage", enrichable: true, optional: true, premium: true, aliases: ["funding", "funding stage", "stage", "series"] },
  { key: "mau", label: "MAU", enrichable: true, optional: true, premium: true, aliases: ["mau", "monthly active users", "active users", "monthly users", "monthly visits"] },
  { key: "store_count", label: "Store Count", enrichable: true, optional: true, premium: true, aliases: ["store count", "stores", "number of stores", "outlets", "offline stores"] },
  { key: "location_count", label: "Location Count", enrichable: true, optional: true, premium: true, aliases: ["location count", "locations", "number of locations", "offices", "branches", "sites"] },
  { key: "countries_served", label: "Countries Served", enrichable: true, optional: true, premium: true, aliases: ["countries served", "countries", "markets served", "markets", "countries of operation"] },
  { key: "description", label: "About", enrichable: true, optional: true, profile: true, aliases: ["about", "description", "company description", "overview"] },
  { key: "company_type", label: "Company Type", enrichable: true, optional: true, profile: true, aliases: ["company type", "ownership", "organization type"] },
  { key: "founded_year", label: "Founded", enrichable: true, optional: true, profile: true, aliases: ["founded", "founded year", "year founded"] },
  { key: "linkedin_employees", label: "Employees on LinkedIn", enrichable: true, optional: true, profile: true, aliases: ["employees on linkedin", "linkedin employees"] },
  { key: "linkedin_followers", label: "LinkedIn Followers", enrichable: true, optional: true, profile: true, aliases: ["linkedin followers", "followers"] },
  { key: "specialties", label: "Specialties", enrichable: true, optional: true, profile: true, aliases: ["specialties", "specialities"] },
];

export const legacyRevenue = (r: { revenuePaid?: boolean | null }) => r.revenuePaid === undefined || r.revenuePaid === null;
export const defaultAccountKeys = (r: { revenuePaid?: boolean | null }) => ACCOUNT_FIELDS.filter((f) => !f.optional || (f.key === "annual_revenue" && legacyRevenue(r))).map((f) => f.key);

export const STANDARD_KEYS = ["category", "business_type", "funding_stage", "technologies", "annual_revenue"] as const;
export const DEEP_KEYS = ["store_count", "mau", "location_count", "countries_served"] as const;
export const PREMIUM_KEYS = [...STANDARD_KEYS, ...DEEP_KEYS] as const;
export const PREMIUM_CREDIT = CREDIT_RATES.standardField;
export const PREMIUM_PRICE: Record<(typeof PREMIUM_KEYS)[number], number> = Object.fromEntries(PREMIUM_KEYS.map((k) => [k, (DEEP_KEYS as readonly string[]).includes(k) ? CREDIT_RATES.deepField : CREDIT_RATES.standardField])) as Record<(typeof PREMIUM_KEYS)[number], number>;
export const premiumPrice = (key: string) => PREMIUM_PRICE[key as keyof typeof PREMIUM_PRICE] ?? PREMIUM_CREDIT;
export const PREMIUM_CHECK_ACCOUNTS = 1000;
export const premiumCreditsNeeded = (keys: string[]) => Array.from(new Set(keys)).filter((k) => k in PREMIUM_PRICE).reduce((sum, k) => sum + premiumPrice(k), 0) * PREMIUM_CHECK_ACCOUNTS;
export const ENRICH_COLUMN_MAX_ACCOUNTS = 50_000;
const ENRICH_COLUMN_INFO: Array<{ key: string; label: string; hint: string }> = [
  { key: "category", label: "Category", hint: "Product category or segment, e.g. Skincare brand" },
  { key: "business_type", label: "Business model", hint: "Whether they sell B2B, B2C or B2B2C" },
  { key: "mau", label: "MAU (monthly visits)", hint: "Monthly visits to their website" },
  { key: "store_count", label: "Store count", hint: "Own or franchised offline stores" },
  { key: "location_count", label: "Location count", hint: "Offices, branches, plants or sites they operate" },
  { key: "funding_stage", label: "Funding stage", hint: "Latest round and total raised to date" },
  { key: "technologies", label: "Technologies", hint: "Tools and platforms found on their website" },
  { key: "annual_revenue", label: "Annual revenue", hint: "Estimated yearly revenue" },
];
export const ENRICH_COLUMNS: Array<{ key: string; label: string; hint: string; price: number }> = ENRICH_COLUMN_INFO
  .filter((c) => ACCOUNT_FIELDS.some((f) => f.key === c.key && f.enrichable))
  .map((c) => ({ ...c, price: ACCOUNT_FIELDS.some((f) => f.key === c.key && f.premium) ? premiumPrice(c.key) : 0 }));
export const ENRICH_COLUMN_KEYS = ENRICH_COLUMNS.map((c) => c.key);
export const LIST_ONLY_COLUMNS = new Set(["business_type"]);
export const ENRICH_MENU = ENRICH_COLUMNS.filter((c) => !LIST_ONLY_COLUMNS.has(c.key));
export const ENRICH_MENU_KEYS = ENRICH_MENU.map((c) => c.key);

export const LEAD_FIELDS: BuildField[] = [
  { key: "full_name", label: "Full Name", aliases: ["name", "full name", "contact name", "lead name", "contact"] },
  { key: "first_name", label: "First Name", aliases: ["first name", "firstname", "given name"] },
  { key: "last_name", label: "Last Name", aliases: ["last name", "lastname", "surname", "family name"] },
  { key: "job_title", label: "Job Title", aliases: ["title", "job title", "designation", "position", "role"] },
  { key: "email", label: "Email", enrichable: true, aliases: ["email", "email address", "work email", "mail"] },
  { key: "phone", label: "Phone", enrichable: true, aliases: ["phone", "mobile", "phone number", "contact number", "number"] },
  { key: "linkedin_url", label: "LinkedIn Profile URL", enrichable: true, aliases: ["linkedin", "linkedin url", "linkedin profile", "profile url", "person linkedin", "contact linkedin"] },
  { key: "company_name", label: "Company Name", aliases: ["company", "company name", "account", "organisation", "organization"] },
  { key: "company_domain", label: "Company Domain", aliases: ["domain", "website", "company domain", "company website", "url"] },
  { key: "headline", label: "Headline", enrichable: true, optional: true, profile: true, aliases: ["headline", "linkedin headline"] },
  { key: "person_city", label: "Lead City", enrichable: true, optional: true, profile: true, aliases: ["lead city", "person city", "contact city"] },
  { key: "person_state", label: "Lead State", enrichable: true, optional: true, profile: true, aliases: ["lead state", "person state", "contact state"] },
  { key: "person_country", label: "Lead Country", enrichable: true, optional: true, profile: true, aliases: ["lead country", "person country", "contact country"] },
  { key: "person_location", label: "Lead Location", enrichable: true, optional: true, aliases: ["lead location", "person location", "contact location"] },
  { key: "current_role_since", label: "In Current Role Since", enrichable: true, optional: true, profile: true, aliases: ["current role since", "role start date", "start date"] },
  { key: "company_since", label: "At Company Since", enrichable: true, optional: true, profile: true, aliases: ["company since", "company start date", "joined company"] },
  { key: "job_change", label: "Recent Job Change", enrichable: true, optional: true, profile: true, aliases: ["job change", "recent job change"] },
  { key: "last_company", label: "Previous Company", enrichable: true, optional: true, profile: true, aliases: ["previous company", "last company", "past company"] },
  { key: "last_title", label: "Previous Title", enrichable: true, optional: true, profile: true, aliases: ["previous title", "last title", "past title"] },
  { key: "education", label: "Education", enrichable: true, optional: true, profile: true, aliases: ["education", "school", "university", "college"] },
  { key: "skills", label: "Skills", enrichable: true, optional: true, profile: true, aliases: ["skills"] },
  { key: "certifications", label: "Certifications", enrichable: true, optional: true, profile: true, aliases: ["certifications", "certificates"] },
  { key: "connections", label: "LinkedIn Connections", enrichable: true, optional: true, profile: true, aliases: ["connections", "linkedin connections"] },
];

export const DEFAULT_TITLES = ["CEO", "CTO", "Head of Marketing", "VP of Sales"];
export const TITLE_SUGGESTIONS = ["CEO", "Founder", "Co-Founder", "CTO", "CFO", "COO", "CMO", "CRO", "Head of Marketing", "VP of Marketing", "VP of Sales", "Head of Sales", "Head of Growth", "Head of Product", "VP Engineering", "Head of IT", "Head of Procurement", "Head of HR", "Head of Ecommerce", "Head of Finance", "Managing Director"];

export type Mapping = Record<string, { column: string; manual?: boolean } | undefined>;

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function autoMap(fields: BuildField[], headers: string[]): Mapping {
  const out: Mapping = {};
  const used = new Set<string>();
  const hs = headers.map((h) => ({ h, n: norm(h) }));
  for (const f of fields) {
    const exact = hs.find((x) => !used.has(x.h) && (x.n === norm(f.label) || f.aliases.includes(x.n)));
    if (exact) { out[f.key] = { column: exact.h }; used.add(exact.h); }
  }
  for (const f of fields) {
    if (out[f.key]) continue;
    const loose = hs.find((x) => !used.has(x.h) && f.aliases.some((a) => a.length > 3 && x.n.includes(a)));
    if (loose) { out[f.key] = { column: loose.h }; used.add(loose.h); }
  }
  return out;
}

export function resolveColumn(headers: string[], pick: { column: string; manual?: boolean } | undefined): string {
  if (!pick || !pick.column) return "";
  if (headers.includes(pick.column)) return pick.column;
  const n = norm(pick.column);
  return headers.find((h) => norm(h) === n) || "";
}

export function normDomain(input: string): string {
  let d = String(input || "").trim().toLowerCase();
  if (!d) return "";
  if (d.includes("@")) d = d.split("@").pop() || "";
  d = d.replace(/^https?:\/\//, "").split("/")[0].split("?")[0].split("#")[0].replace(/^www\./, "").replace(/[.,;]+$/, "");
  return d.includes(".") ? d : "";
}

export function estimateMinutes(o: { journey: "enrich" | "generate"; accounts: number; leadSearchAccounts: number; linkedinGaps: number; scoring: boolean }): number {
  if (o.journey === "generate") return Math.round(5 + o.leadSearchAccounts * 0.025 + 3);
  const scoreSec = o.scoring ? o.accounts * 3 + Math.ceil(o.accounts / 200) * 20 : 0;
  const leadSec = o.leadSearchAccounts * 6;
  const liSec = o.linkedinGaps * 2;
  return Math.max(2, Math.round((scoreSec + leadSec + liSec) / 60) + 1);
}
