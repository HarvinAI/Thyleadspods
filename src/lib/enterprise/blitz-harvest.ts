import { harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { harvestJobs } from "@/lib/models/harvest-job";
import { normalizeDomain } from "@/lib/accounts-domain";
import { categoryRootSlices, categorySliceFilters, categorySliceLabel, nextCategorySlice, splitCategorySlice, type CategorySlice } from "@/lib/enterprise/category-harvest";
import { COUNTRY_CAP, DEFAULT_COUNTRY_DAILY_CAP, MAX_COUNTRY_TARGET, nextSlice, rootSlice, sliceFilters as countrySliceFilters, sliceLabel as countrySliceLabel, splitSlice, type CountrySlice } from "@/lib/enterprise/country-harvest";

// Bulk company harvest from Blitz Company Search into the global `master_companies` collection.
// One HarvestJob per category; the worker fetches one page (≤50 companies, 1 Blitz record each) per step,
// saves the cursor after every page, and stops at the job's target.
// Blitz stops paginating one search at 50,000 results, so each category is cut into slices: its own filters
// narrowed to one employee band and one sales region (8 × 4 = 32), and any of those still over the cap is split
// further (industry, founded year, employee count; lib/enterprise/category-harvest.ts). Country jobs slice the
// same way from employee count down (lib/enterprise/country-harvest.ts).

const SEARCH_URL = "https://api.blitz-api.ai/v2/search/companies";
const PAGE = 50;
export const BLITZ_SEARCH_CAP = 50_000;
export const DEFAULT_TARGET = 200_000;

export const MAX_TARGET = MAX_COUNTRY_TARGET; // slices are split until each fits, so the 50,000 cap no longer limits a category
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
type JobDoc = {
  key: string; label: string; filters: Record<string, unknown>; target: number; status: string; cursor: string | null; fetched: number; inserted: number; pages: number; consecutiveErrors: number; totalResults?: number | null; slice?: number; sliceFetched?: number;
  mode?: "category" | "country"; country?: string; minEmployees?: number; dailyCap?: number; day?: string; usedToday?: number; slices?: Array<CountrySlice | CategorySlice>;
};

async function pauseAllForQuota(message: string) {
  const HarvestJob = await harvestJobs();
  await HarvestJob.updateMany({ status: "running" }, { $set: { status: "quota", error: message } });
}

// Non-200 answers from Blitz, the same for category and country jobs. Returns the wait before the next request.
async function failure(job: JobDoc, status: number, json: SearchResponse | null, where: string): Promise<number> {
  const HarvestJob = await harvestJobs();
  const wait = 1000 / rps();
  if (status === 402) { await pauseAllForQuota(`Paused: Blitz records for this cycle are used up. ${json?.message || ""}`.trim()); return wait; }
  if (status === 429) return 5_000;
  if (status === 401 || status === 403) { await HarvestJob.updateMany({ status: "running" }, { $set: { status: "error", error: "Blitz rejected the API key (BLITZ_API_KEY)." } }); return wait; }
  if (status === 400 || status === 422) {
    const detail = (json?.errors || []).map((e) => `${e.field || ""}: ${e.message || ""}`).join("; ");
    await HarvestJob.updateOne({ key: job.key }, { $set: { status: "error", error: `Blitz refused the request (${status})${where ? ` on ${where}` : ""}: ${json?.message || ""}${detail ? ` ${detail}` : ""}`.trim() } });
    return wait;
  }
  const errors = job.consecutiveErrors + 1;
  await HarvestJob.updateOne({ key: job.key }, { $set: { consecutiveErrors: errors, error: `${status || "network"}: ${json?.message || "Blitz error"}`, ...(errors >= MAX_CONSECUTIVE_ERRORS ? { status: "error" } : {}) } });
  return Math.min(60_000, 2_000 * 2 ** errors);
}

async function checkReserve(json: SearchResponse) {
  const left = json.fair_usage?.records_remaining;
  if (typeof left === "number" && left < reserve()) {
    await pauseAllForQuota(`Paused: Blitz has ${left.toLocaleString()} records left this cycle (reserve ${reserve().toLocaleString()} is kept for live lists).${json.fair_usage?.next_reset_at ? ` Resets ${json.fair_usage.next_reset_at}.` : ""}`);
  }
}

const utcDay = () => new Date().toISOString().slice(0, 10);
const nextUtcMidnight = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d; };

// How a job's slices are made, filtered, split and labelled: country jobs (country-harvest.ts) or category jobs
// (category-harvest.ts). Both kinds share the step below.
type AnySlice = CountrySlice | CategorySlice;
type Kit = {
  roots: () => AnySlice[];
  filters: (s: AnySlice) => Record<string, unknown>;
  label: (s: AnySlice) => string;
  split: (s: AnySlice) => { by: string; children: Array<Record<string, unknown>> } | null;
  next: (slices: AnySlice[]) => number;
  rootIsTotal: boolean; // the first slice is the whole search (country), so its count is the job's total
};

function kitFor(job: JobDoc): Kit {
  if (job.mode === "country") {
    return {
      roots: () => [rootSlice(job.minEmployees || 1)],
      filters: (s) => countrySliceFilters(job.country || "", s as CountrySlice),
      label: (s) => countrySliceLabel(s as CountrySlice),
      split: (s) => splitSlice(s as CountrySlice),
      next: (sl) => nextSlice(sl as CountrySlice[]),
      rootIsTotal: true,
    };
  }
  const industries = ((job.filters.company as { industry?: { include?: string[] } } | undefined)?.industry?.include) || [];
  return {
    roots: () => categoryRootSlices(industries, { slice: job.slice, sliceFetched: job.sliceFetched, cursor: typeof job.slice === "number" ? job.cursor : null }),
    filters: (s) => categorySliceFilters(job.filters, s as CategorySlice),
    label: (s) => categorySliceLabel(s as CategorySlice),
    split: (s) => splitCategorySlice(s as CategorySlice),
    next: (sl) => nextCategorySlice(sl as CategorySlice[]),
    rootIsTotal: false,
  };
}

// One request for a sliced job: count a slice (1-record probe; split it if it's over the cap) or fetch the next
// page of a slice that fits. Slices live on the job document and are only ever appended, so array indexes are
// stable and each step updates just the fields it changed (native driver: positional paths into a Mixed array).
// Country jobs also respect a daily record limit.
async function slicedStep(job: JobDoc): Promise<number> {
  const HarvestJob = await harvestJobs();
  const coll = HarvestJob.collection;
  const kit = kitFor(job);
  const isCountry = job.mode === "country";
  const wait = 1000 / rps();
  const day = utcDay();
  const usedToday = job.day === day ? job.usedToday || 0 : 0;
  const dailyCap = isCountry ? job.dailyCap || DEFAULT_COUNTRY_DAILY_CAP : Infinity;
  if (usedToday >= dailyCap) {
    await coll.updateOne({ key: job.key }, { $set: { day, usedToday, sleepUntil: nextUtcMidnight(), error: "" } });
    return 0;
  }
  const leftForTarget = job.target - job.fetched;
  if (leftForTarget <= 0) {
    await coll.updateOne({ key: job.key }, { $set: { status: "done", finishedAt: new Date(), sleepUntil: null, cursor: null } });
    return 0;
  }
  // A category's total (shown on the page, and compared with the slices) is one unsliced 1-record probe.
  if (!isCountry && typeof job.totalResults !== "number") {
    const { status, json } = await blitzSearch(job.filters, 1, null);
    if (status !== 200 || !json) return failure(job, status, json, "the category count");
    const rows = json.results || [];
    const { upserted } = await storeCompanies(rows, job.label);
    await coll.updateOne({ key: job.key }, { $set: { totalResults: typeof json.total_results === "number" ? json.total_results : rows.length, fetched: job.fetched + rows.length, inserted: job.inserted + upserted, pages: job.pages + 1, lastPageAt: new Date(), error: "", consecutiveErrors: 0 } });
    await checkReserve(json);
    return wait;
  }
  let slices = (job.slices || []) as AnySlice[];
  if (slices.length === 0) {
    slices = kit.roots();
    await coll.updateOne({ key: job.key }, { $set: { slices, cursor: null } });
  }
  const i = kit.next(slices);
  if (i < 0) {
    await coll.updateOne({ key: job.key }, { $set: { status: "done", finishedAt: new Date(), sleepUntil: null, cursor: null } });
    return 0;
  }
  const s = slices[i];
  const counting = s.state === "count";
  const room = Math.max(1, Math.min(dailyCap - usedToday, leftForTarget));
  const max = counting ? 1 : Math.min(PAGE, COUNTRY_CAP - s.fetched, room);
  const { status, json } = await blitzSearch(kit.filters(s), max, counting ? null : s.cursor);
  if (status !== 200 || !json) return failure(job, status, json, kit.label(s));

  const rows = json.results || [];
  const { upserted } = await storeCompanies(rows, job.label);
  const used = typeof json.fair_usage?.records_used === "number" ? json.fair_usage.records_used : rows.length;
  const set: Record<string, unknown> = {
    fetched: job.fetched + rows.length, pages: job.pages + 1, inserted: job.inserted + upserted, consecutiveErrors: 0, error: "", lastPageAt: new Date(),
    day, usedToday: usedToday + used, sleepUntil: null,
  };
  const push: Array<Record<string, unknown>> = [];
  if (counting) {
    const total = typeof json.total_results === "number" ? json.total_results : rows.length;
    set[`slices.${i}.total`] = total;
    if (i === 0 && kit.rootIsTotal) set.totalResults = total;
    if (total === 0) set[`slices.${i}.state`] = "done";
    // Exactly 50,000 may be Blitz reporting its cap rather than the real count, so that is split too.
    else if (total < COUNTRY_CAP) {
      // Under the cap and already walked to the end by the old fixed-slice harvest: nothing new to buy.
      // Else walk it, continuing an old in-progress cursor if it has one.
      set[`slices.${i}.state`] = (s as CategorySlice).pre ? "done" : "walk";
    } else {
      const sp = kit.split(s);
      if (!sp) { set[`slices.${i}.state`] = "walk"; set[`slices.${i}.capped`] = true; if ((s as CategorySlice).pre) set[`slices.${i}.state`] = "done"; }
      else {
        set[`slices.${i}.state`] = "split";
        set[`slices.${i}.splitBy`] = sp.by;
        set[`slices.${i}.cursor`] = null;
        set[`slices.${i}.children`] = sp.children.map((_, k) => slices.length + k);
        for (const c of sp.children) push.push({ ...c, state: "count", total: null, fetched: 0, cursor: null, parent: i });
      }
    }
    // Once every child of a split is counted, compare their sum with the parent's total.
    if (s.parent >= 0) {
      const p = slices[s.parent];
      const totals = (p.children || []).map((k) => (k === i ? total : slices[k]?.total));
      if (totals.every((t) => typeof t === "number") && typeof p.total === "number" && p.total !== COUNTRY_CAP) set[`slices.${s.parent}.diff`] = p.total - (totals as number[]).reduce((a, b) => a + b, 0);
    }
  } else {
    const fetched = s.fetched + rows.length;
    const next = json.cursor || null;
    const done = !next || rows.length === 0 || fetched >= Math.min(COUNTRY_CAP, s.total ?? COUNTRY_CAP);
    set[`slices.${i}.fetched`] = fetched;
    set[`slices.${i}.cursor`] = done ? null : next;
    if (done) set[`slices.${i}.state`] = "done";
  }
  // Children are appended first (MongoDB can't $set inside an array and $push to it in one update); if the
  // second write failed, the parent would simply be counted and split again.
  if (push.length) await coll.updateOne({ key: job.key }, { $push: { slices: { $each: push } } } as Record<string, unknown>);
  await coll.updateOne({ key: job.key }, { $set: set });
  await checkReserve(json);
  return wait;
}

// Fetches exactly one page (or one count) for one job. Returns how long the caller should wait before the next request.
export async function harvestStep(job: JobDoc): Promise<number> {
  if (job.mode !== "country" && !(job.slices && job.slices.length)) {
    // An old unsliced search that already returned every match: slicing would only buy the same companies again.
    const allFetched = typeof job.slice !== "number" && !job.cursor && job.fetched > 0 && job.fetched < BLITZ_SEARCH_CAP && typeof job.totalResults === "number" && job.fetched >= job.totalResults;
    if (allFetched) {
      await (await harvestJobs()).updateOne({ key: job.key }, { $set: { status: "done", finishedAt: new Date(), cursor: null } });
      return 0;
    }
  }
  return slicedStep(job);
}

async function claimNext(): Promise<JobDoc | null> {
  const HarvestJob = await harvestJobs();
  const now = new Date();
  // Round-robin across running categories: the one that fetched least recently goes next. A country job that
  // reached its daily record limit sleeps until the next UTC day.
  return HarvestJob.findOneAndUpdate(
    { status: "running", $and: [{ $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] }, { $or: [{ sleepUntil: null }, { sleepUntil: { $lt: now } }] }] },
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
