import { harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { harvestJobs } from "@/lib/models/harvest-job";
import { normalizeDomain } from "@/lib/accounts-domain";

// Bulk company harvest from Blitz Company Search into the global `master_companies` collection.
// One HarvestJob per category; the worker fetches one page (≤50 companies, 1 Blitz record each) per step,
// saves the cursor after every page, and stops at the job's target.
// Blitz stops paginating one search at 50,000 results, so each category is walked as SLICES: its own filters
// narrowed to one employee band and one sales region (8 × 4 = 32 searches, each under the cap), biggest
// companies first. A slice that runs dry or hits the cap moves the job to the next slice.

const SEARCH_URL = "https://api.blitz-api.ai/v2/search/companies";
const PAGE = 50;
export const BLITZ_SEARCH_CAP = 50_000;
export const DEFAULT_TARGET = 200_000;

const BANDS = ["10001+", "5001-10000", "1001-5000", "501-1000", "201-500", "51-200", "11-50", "1-10"];
const REGIONS = ["NORAM", "EMEA", "APAC", "LATAM"];
export const SLICES = BANDS.flatMap((band) => REGIONS.map((region) => ({ band, region })));
export const MAX_TARGET = SLICES.length * BLITZ_SEARCH_CAP;

// The category's filters narrowed to one slice. Countries set on the category still apply (all filters are AND).
export function sliceFilters(base: Record<string, unknown>, i: number): Record<string, unknown> {
  const { band, region } = SLICES[i];
  const company = { ...((base.company as Record<string, unknown>) || {}) };
  company.employee_range = [band];
  company.hq = { ...((company.hq as Record<string, unknown>) || {}), sales_region: [region] };
  return { ...base, company };
}
export const sliceLabel = (i: number) => (SLICES[i] ? `${SLICES[i].band} employees, ${SLICES[i].region}` : "");
const MAX_CONSECUTIVE_ERRORS = 5;
const LEASE_MS = 60_000;
const IDLE_MS = 15_000;

const rps = () => Math.max(0.2, Math.min(25, Number(process.env.BLITZ_HARVEST_RPS) || 4));
// Records kept back for live Data Building lists; the harvest stops when Blitz reports fewer remaining.
const reserve = () => Math.max(0, Number(process.env.BLITZ_HARVEST_RESERVE) || 20_000);
const apiKey = () => (process.env.BLITZ_API_KEY || "").trim();

export type HarvestCategory = { key: string; label: string; industries: string[]; keywords?: string[] };

// Blitz only accepts its own industry values (a 422 otherwise). Fintech, Payments, SaaS and D2C are not
// LinkedIn industries, so they combine broad industries with keywords (filters are AND, values inside one are OR).
export const DEFAULT_CATEGORIES: HarvestCategory[] = [
  { key: "fintech", label: "Fintech", industries: ["Financial Services", "Banking", "Credit Intermediation", "Loan Brokers", "Software Development", "Technology; Information and Internet"], keywords: ["fintech", "financial technology", "neobank", "lending platform"] },
  { key: "payments", label: "Payments", industries: ["Financial Services", "Banking", "Software Development", "Technology; Information and Internet", "IT Services and IT Consulting"], keywords: ["payments", "payment gateway", "payment processing", "payment solutions"] },
  { key: "saas", label: "SaaS", industries: ["Software Development", "Computer Software", "Technology; Information and Internet", "Data Infrastructure and Analytics", "Business Intelligence Platforms"], keywords: ["saas", "software as a service", "cloud platform", "b2b software"] },
  { key: "ecommerce", label: "E-Commerce", industries: ["Online and Mail Order Retail", "Internet Marketplace Platforms", "Retail", "Retail Apparel and Fashion"], keywords: ["ecommerce", "e-commerce", "online store", "online shopping", "marketplace"] },
  { key: "d2c", label: "D2C", industries: ["Consumer Goods", "Retail", "Online and Mail Order Retail", "Apparel and Fashion", "Retail Apparel and Fashion", "Cosmetics", "Personal Care Product Manufacturing", "Food and Beverage Manufacturing", "Food and Beverages", "Consumer Electronics", "Luxury Goods and Jewelry", "Sporting Goods"], keywords: ["d2c", "dtc", "direct to consumer", "direct-to-consumer"] },
  { key: "healthcare", label: "Healthcare", industries: ["Hospitals and Health Care", "Hospital and Health Care", "Hospitals", "Medical Practices", "Medical Practice", "Medical Equipment Manufacturing", "Medical Device", "Medical and Diagnostic Laboratories", "Pharmaceutical Manufacturing", "Pharmaceuticals", "Biotechnology Research", "Mental Health Care", "Outpatient Care Centers", "Home Health Care Services"] },
  { key: "it_services", label: "IT Services", industries: ["IT Services and IT Consulting", "Information Technology and Services", "IT System Custom Software Development", "IT System Data Services", "IT System Design Services", "IT System Operations and Maintenance", "IT System Testing and Evaluation", "IT System Training and Support"] },
  { key: "edtech", label: "EdTech", industries: ["E-Learning Providers", "E-learning", "Education", "Education Management", "Professional Training and Coaching", "Technical and Vocational Training", "Software Development", "Technology; Information and Internet"], keywords: ["edtech", "education technology", "online learning", "e-learning platform", "learning management system", "online courses"] },
  { key: "logistics", label: "Logistics", industries: ["Logistics and Supply Chain", "Transportation; Logistics; Supply Chain and Storage", "Freight and Package Transportation", "Package/Freight Delivery", "Truck Transportation", "Transportation/Trucking/Railroad", "Warehousing", "Warehousing and Storage", "Maritime Transportation", "Rail Transportation", "Import and Export"] },
  { key: "manufacturing", label: "Manufacturing", industries: ["Manufacturing", "Industrial Machinery Manufacturing", "Machinery Manufacturing", "Machinery", "Industrial Automation", "Mechanical Or Industrial Engineering", "Electrical Equipment Manufacturing", "Appliances; Electrical; and Electronics Manufacturing", "Computers and Electronics Manufacturing", "Semiconductor Manufacturing", "Fabricated Metal Products", "Plastics Manufacturing", "Chemical Manufacturing", "Textile Manufacturing", "Packaging and Containers Manufacturing"] },
  { key: "retail", label: "Retail", industries: ["Retail", "Retail Apparel and Fashion", "Retail Groceries", "Supermarkets", "Food and Beverage Retail", "Retail Furniture and Home Furnishings", "Retail Appliances; Electrical; and Electronic Equipment", "Retail Health and Personal Care Products", "Retail Luxury Goods and Jewelry", "Retail Office Supplies and Gifts", "Retail Pharmacies", "Retail Building Materials and Garden Equipment", "Retail Motor Vehicles"] },
  { key: "insurance", label: "Insurance", industries: ["Insurance", "Insurance Carriers", "Insurance Agencies and Brokerages", "Insurance and Employee Benefit Funds", "Claims Adjusting; Actuarial Services"] },
  { key: "banking", label: "Banking", industries: ["Banking", "Savings Institutions", "Investment Banking", "Credit Intermediation"] },
  { key: "travel", label: "Travel", industries: ["Travel Arrangements", "Leisure; Travel and Tourism", "Hospitality", "Hotels and Motels", "Bed-and-Breakfasts; Hostels; Homestays", "Airlines and Aviation", "Airlines/Aviation", "Sightseeing Transportation"] },
  { key: "telecom", label: "Telecom", industries: ["Telecommunications", "Telecommunications Carriers", "Wireless", "Wireless Services", "Satellite Telecommunications", "Communications Equipment Manufacturing"] },
  { key: "media", label: "Media", industries: ["Media Production", "Broadcast Media", "Broadcast Media Production and Distribution", "Radio and Television Broadcasting", "Online Audio and Video Media", "Online Media", "Entertainment", "Entertainment Providers", "Movies; Videos; and Sound", "Motion Pictures and Film", "Animation and Post-production", "Publishing", "Newspaper Publishing", "Book and Periodical Publishing", "Internet News", "Internet Publishing"] },
  { key: "martech", label: "Martech", industries: ["Software Development", "Computer Software", "Technology; Information and Internet", "IT Services and IT Consulting", "Marketing Services", "Marketing and Advertising", "Advertising Services"], keywords: ["martech", "marketing technology", "marketing automation", "adtech", "advertising technology", "customer engagement platform", "email marketing software"] },
  { key: "real_estate", label: "Real Estate", industries: ["Real Estate", "Commercial Real Estate", "Real Estate Agents and Brokers", "Leasing Residential Real Estate", "Leasing Non-residential Real Estate", "Real Estate and Equipment Rental Services"] },
  { key: "gaming", label: "Gaming", industries: ["Computer Games", "Mobile Games", "Mobile Gaming Apps"] },
  { key: "cybersecurity", label: "Cybersecurity", industries: ["Computer and Network Security", "Data Security Software Products"] },
  { key: "ai_ml", label: "AI / ML", industries: ["Software Development", "Technology; Information and Internet", "IT Services and IT Consulting", "Data Infrastructure and Analytics", "Business Intelligence Platforms", "Information Services", "Research Services", "Robotics Engineering"], keywords: ["artificial intelligence", "machine learning", "generative ai", "deep learning", "computer vision", "natural language processing", "large language models"] },
  { key: "beauty", label: "Beauty", industries: ["Cosmetics", "Personal Care Product Manufacturing", "Retail Health and Personal Care Products", "Personal Care Services"] },
  { key: "consumer_goods", label: "Consumer Goods", industries: ["Consumer Goods", "Consumer Electronics", "Food and Beverage Manufacturing", "Food and Beverages", "Beverage Manufacturing", "Household Appliance Manufacturing", "Furniture and Home Furnishings Manufacturing", "Soap and Cleaning Product Manufacturing", "Apparel and Fashion", "Apparel Manufacturing", "Footwear Manufacturing", "Luxury Goods and Jewelry", "Sporting Goods", "Sporting Goods Manufacturing"] },
  { key: "automotive", label: "Automotive", industries: ["Automotive", "Motor Vehicle Manufacturing", "Motor Vehicle Parts Manufacturing", "Alternative Fuel Vehicle Manufacturing", "Transportation Equipment Manufacturing", "Wholesale Motor Vehicles and Parts", "Retail Motor Vehicles", "Vehicle Repair and Maintenance"] },
  { key: "energy", label: "Energy", industries: ["Oil and Energy", "Oil and Gas", "Oil; Gas; and Mining", "Oil Extraction", "Natural Gas Distribution", "Utilities", "Electric Power Generation", "Electric Power Transmission; Control; and Distribution", "Renewable Energy Power Generation", "Renewable Energy Equipment Manufacturing", "Renewables and Environment", "Services for Renewable Energy", "Solar Electric Power Generation", "Wind Electric Power Generation", "Energy Technology"] },
];

export function filtersFor(c: { industries: string[]; keywords?: string[]; countries?: string[] }) {
  const company: Record<string, unknown> = { industry: { include: c.industries } };
  if (c.keywords?.length) company.keywords = { include: c.keywords };
  if (c.countries?.length) company.hq = { country_code: c.countries.map((x) => x.trim().toUpperCase()).filter(Boolean) };
  return { company };
}

type BlitzCompany = {
  linkedin_url?: string; linkedin_id?: number; name?: string; about?: string; specialties?: string[] | null; industry?: string; type?: string;
  size?: string; revenue_range?: string; employees_on_linkedin?: number; followers?: number; founded_year?: number | null;
  hq?: { city?: string | null; state?: string | null; country_code?: string | null; country_name?: string | null; region?: string | null; continent?: string | null } | null;
  domain?: string | null; website?: string | null;
};
type SearchResponse = {
  total_results?: number; results?: BlitzCompany[]; cursor?: string | null;
  fair_usage?: { records_used?: number; records_remaining?: number; next_reset_at?: string };
  message?: string; errors?: Array<{ field?: string; message?: string }>;
};

export async function blitzSearch(filters: Record<string, unknown>, maxResults: number, cursor: string | null) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const r = await fetch(SEARCH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey() },
      body: JSON.stringify({ ...filters, max_results: Math.max(1, Math.min(PAGE, maxResults)), cursor }),
      signal: ctrl.signal,
      cache: "no-store",
    });
    const json = (await r.json().catch(() => null)) as SearchResponse | null;
    return { status: r.status, json };
  } catch (e) {
    return { status: 0, json: { message: e instanceof Error ? (e.name === "AbortError" ? "Blitz did not respond in time" : e.message) : "Network error" } as SearchResponse };
  } finally {
    clearTimeout(t);
  }
}

export function canonicalLinkedin(url: string): string {
  const s = String(url || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^[a-z]{2,3}\./, "www.").replace(/^linkedin\.com/, "www.linkedin.com").split(/[?#]/)[0].replace(/\/+$/, "");
  return /^www\.linkedin\.com\/(company|school|showcase)\/[^/]+/.test(s) ? `https://${s}` : "";
}

const txt = (v: unknown, max = 500) => String(v ?? "").trim().slice(0, max);
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export async function storeCompanies(rows: BlitzCompany[], category: string): Promise<{ upserted: number; skipped: number }> {
  const now = new Date();
  const ops: Array<Record<string, unknown>> = [];
  let skipped = 0;
  for (const c of rows) {
    const linkedinUrl = canonicalLinkedin(c.linkedin_url || "");
    if (!linkedinUrl) { skipped += 1; continue; }
    const hq = c.hq || {};
    ops.push({
      updateOne: {
        filter: { linkedinUrl },
        update: {
          $set: {
            linkedinId: numOrNull(c.linkedin_id), name: txt(c.name, 200), domain: normalizeDomain(c.domain || c.website || ""), website: txt(c.website, 300),
            industry: txt(c.industry, 120), about: txt(c.about, 4000), specialties: Array.isArray(c.specialties) ? c.specialties.map((s) => txt(s, 120)).filter(Boolean).slice(0, 40) : [],
            type: txt(c.type, 60), size: txt(c.size, 30), revenueRange: txt(c.revenue_range, 40),
            employeesOnLinkedin: numOrNull(c.employees_on_linkedin), followers: numOrNull(c.followers), foundedYear: numOrNull(c.founded_year),
            hq: { city: txt(hq.city, 120), state: txt(hq.state, 120), countryCode: txt(hq.country_code, 3).toUpperCase(), countryName: txt(hq.country_name, 120), region: txt(hq.region, 120), continent: txt(hq.continent, 60) },
            lastSeenAt: now,
          },
          $addToSet: { categories: category },
          $setOnInsert: { firstSeenAt: now, source: "blitz_search" },
        },
        upsert: true,
      },
    });
  }
  if (ops.length === 0) return { upserted: 0, skipped };
  const MasterCompany = await masterCompanies();
  const res = await MasterCompany.bulkWrite(ops as Parameters<typeof MasterCompany.bulkWrite>[0], { ordered: false });
  return { upserted: res.upsertedCount || 0, skipped };
}

// `slice` is missing on jobs created before slicing: they finish their original single search first (slice -1).
type JobDoc = { key: string; label: string; filters: Record<string, unknown>; target: number; status: string; cursor: string | null; fetched: number; inserted: number; pages: number; consecutiveErrors: number; totalResults?: number | null; slice?: number; sliceFetched?: number };

async function pauseAllForQuota(message: string) {
  const HarvestJob = await harvestJobs();
  await HarvestJob.updateMany({ status: "running" }, { $set: { status: "quota", error: message } });
}

// Fetches exactly one page for one job. Returns how long the caller should wait before the next request.
export async function harvestStep(job: JobDoc): Promise<number> {
  const HarvestJob = await harvestJobs();
  const wait = 1000 / rps();
  const finish = { status: "done", finishedAt: new Date(), cursor: null };
  const slice = typeof job.slice === "number" ? job.slice : job.cursor ? -1 : 0;
  const leftForTarget = job.target - job.fetched;
  // An old unsliced search that already returned every match: the slices would only buy the same companies again.
  const allFetched = typeof job.slice !== "number" && !job.cursor && job.fetched > 0 && job.fetched < BLITZ_SEARCH_CAP && typeof job.totalResults === "number" && job.fetched >= job.totalResults;
  if (leftForTarget <= 0 || slice >= SLICES.length || allFetched) {
    await HarvestJob.updateOne({ key: job.key }, { $set: finish });
    return 0;
  }
  const sliceSoFar = slice === -1 ? job.fetched : job.sliceFetched || 0;
  const filters = slice === -1 ? job.filters : sliceFilters(job.filters, slice);
  const { status, json } = await blitzSearch(filters, Math.min(leftForTarget, BLITZ_SEARCH_CAP - sliceSoFar), job.cursor);

  if (status === 200 && json) {
    const rows = json.results || [];
    const { upserted } = await storeCompanies(rows, job.label);
    const fetched = job.fetched + rows.length;
    const next = json.cursor || null;
    const sliceDone = !next || rows.length === 0 || sliceSoFar + rows.length >= BLITZ_SEARCH_CAP;
    const finished = fetched >= job.target || (sliceDone && slice + 1 >= SLICES.length);
    await HarvestJob.updateOne({ key: job.key }, {
      $set: {
        fetched, pages: job.pages + 1, inserted: job.inserted + upserted, consecutiveErrors: 0, error: "", lastPageAt: new Date(),
        ...(sliceDone ? { slice: slice + 1, sliceFetched: 0, cursor: null } : { slice, sliceFetched: sliceSoFar + rows.length, cursor: next }),
        // total_results of a slice is only that slice's count; the category total comes from the unsliced search or Count matches.
        ...(slice === -1 && typeof json.total_results === "number" ? { totalResults: json.total_results } : {}),
        ...(finished ? finish : {}),
      },
    });
    const left = json.fair_usage?.records_remaining;
    if (typeof left === "number" && left < reserve()) {
      await pauseAllForQuota(`Paused: Blitz has ${left.toLocaleString()} records left this cycle (reserve ${reserve().toLocaleString()} is kept for live lists).${json.fair_usage?.next_reset_at ? ` Resets ${json.fair_usage.next_reset_at}.` : ""}`);
    }
    return wait;
  }
  if (status === 402) { await pauseAllForQuota(`Paused: Blitz records for this cycle are used up. ${json?.message || ""}`.trim()); return wait; }
  if (status === 429) return 5_000;
  if (status === 401 || status === 403) { await HarvestJob.updateMany({ status: "running" }, { $set: { status: "error", error: "Blitz rejected the API key (BLITZ_API_KEY)." } }); return wait; }
  if (status === 400 || status === 422) {
    const detail = (json?.errors || []).map((e) => `${e.field || ""}: ${e.message || ""}`).join("; ");
    await HarvestJob.updateOne({ key: job.key }, { $set: { status: "error", error: `Blitz refused the request (${status})${slice >= 0 ? ` on slice ${sliceLabel(slice)}` : ""}: ${json?.message || ""}${detail ? ` ${detail}` : ""}`.trim() } });
    return wait;
  }
  const errors = job.consecutiveErrors + 1;
  await HarvestJob.updateOne({ key: job.key }, { $set: { consecutiveErrors: errors, error: `${status || "network"}: ${json?.message || "Blitz error"}`, ...(errors >= MAX_CONSECUTIVE_ERRORS ? { status: "error" } : {}) } });
  return Math.min(60_000, 2_000 * 2 ** errors);
}

async function claimNext(): Promise<JobDoc | null> {
  const HarvestJob = await harvestJobs();
  const now = new Date();
  // Round-robin across running categories: the one that fetched least recently goes next.
  return HarvestJob.findOneAndUpdate(
    { status: "running", $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
    { $set: { leaseUntil: new Date(now.getTime() + LEASE_MS) } },
    { sort: { lastPageAt: 1 }, new: true },
  ).lean<JobDoc | null>();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let started = false;

export function startHarvestWorker() {
  if (started) return;
  started = true;
  void (async () => {
    for (;;) {
      let wait = IDLE_MS;
      try {
        if (!apiKey() || !harvestDbConfigured()) { await sleep(IDLE_MS * 4); continue; }
        const job = await claimNext();
        if (job) {
          try { wait = await harvestStep(job); } finally { await (await harvestJobs()).updateOne({ key: job.key }, { $set: { leaseUntil: null } }); }
        }
      } catch (e) {
        console.error("[blitz-harvest]", e instanceof Error ? e.message : e);
      }
      await sleep(wait);
    }
  })();
}
