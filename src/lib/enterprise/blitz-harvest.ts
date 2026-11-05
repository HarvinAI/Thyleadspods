import { connectDB } from "@/lib/mongodb";
import MasterCompany from "@/lib/models/master-company";
import HarvestJob from "@/lib/models/harvest-job";
import { normalizeDomain } from "@/lib/accounts-domain";

// Bulk company harvest from Blitz Company Search into the global `master_companies` collection.
// One HarvestJob per category; the worker fetches one page (≤50 companies, 1 Blitz record each) per step,
// saves the cursor after every page, and stops at the job's target (Blitz caps one search at 50,000).

const SEARCH_URL = "https://api.blitz-api.ai/v2/search/companies";
const PAGE = 50;
export const BLITZ_SEARCH_CAP = 50_000;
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
  const res = await MasterCompany.bulkWrite(ops as Parameters<typeof MasterCompany.bulkWrite>[0], { ordered: false });
  return { upserted: res.upsertedCount || 0, skipped };
}

type JobDoc = { key: string; label: string; filters: Record<string, unknown>; target: number; status: string; cursor: string | null; fetched: number; inserted: number; pages: number; consecutiveErrors: number };

async function pauseAllForQuota(message: string) {
  await HarvestJob.updateMany({ status: "running" }, { $set: { status: "quota", error: message } });
}

// Fetches exactly one page for one job. Returns how long the caller should wait before the next request.
export async function harvestStep(job: JobDoc): Promise<number> {
  const wait = 1000 / rps();
  const remaining = Math.min(job.target, BLITZ_SEARCH_CAP) - job.fetched;
  if (remaining <= 0) {
    await HarvestJob.updateOne({ key: job.key }, { $set: { status: "done", finishedAt: new Date(), cursor: null } });
    return 0;
  }
  const { status, json } = await blitzSearch(job.filters, remaining, job.cursor);

  if (status === 200 && json) {
    const rows = json.results || [];
    const { upserted } = await storeCompanies(rows, job.label);
    const fetched = job.fetched + rows.length;
    const next = json.cursor || null;
    const finished = !next || rows.length === 0 || fetched >= Math.min(job.target, BLITZ_SEARCH_CAP);
    await HarvestJob.updateOne({ key: job.key }, {
      $set: {
        cursor: finished ? null : next, fetched, pages: job.pages + 1, inserted: job.inserted + upserted, consecutiveErrors: 0, error: "", lastPageAt: new Date(),
        ...(typeof json.total_results === "number" ? { totalResults: json.total_results } : {}),
        ...(finished ? { status: "done", finishedAt: new Date() } : {}),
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
    await HarvestJob.updateOne({ key: job.key }, { $set: { status: "error", error: `Blitz refused the request (${status}): ${json?.message || ""}${detail ? ` ${detail}` : ""}`.trim() } });
    return wait;
  }
  const errors = job.consecutiveErrors + 1;
  await HarvestJob.updateOne({ key: job.key }, { $set: { consecutiveErrors: errors, error: `${status || "network"}: ${json?.message || "Blitz error"}`, ...(errors >= MAX_CONSECUTIVE_ERRORS ? { status: "error" } : {}) } });
  return Math.min(60_000, 2_000 * 2 ** errors);
}

async function claimNext(): Promise<JobDoc | null> {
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
        if (!apiKey()) { await sleep(IDLE_MS * 4); continue; }
        await connectDB();
        const job = await claimNext();
        if (job) {
          try { wait = await harvestStep(job); } finally { await HarvestJob.updateOne({ key: job.key }, { $set: { leaseUntil: null } }); }
        }
      } catch (e) {
        console.error("[blitz-harvest]", e instanceof Error ? e.message : e);
      }
      await sleep(wait);
    }
  })();
}
