import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { harvestJobs } from "@/lib/models/harvest-job";
import { masterCompanies } from "@/lib/models/master-company";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { CATEGORY_ROOTS, summariseCategory, type CategorySlice } from "@/lib/enterprise/category-harvest";
import { BLITZ_SEARCH_CAP, DEFAULT_CATEGORIES, DEFAULT_TARGET, MAX_TARGET, blitzSearch, filtersFor } from "@/lib/enterprise/blitz-harvest";
import { DEFAULT_COUNTRY_DAILY_CAP, DEFAULT_COUNTRY_TARGET, MAX_COUNTRY_TARGET, MAX_EMPLOYEES, summarise, type CountrySlice } from "@/lib/enterprise/country-harvest";
import { countryName } from "@/lib/enterprise/countries";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const NO_DB = "Data Harvest has no database configured yet. Set HARVEST_MONGO_URI on the server and restart.";
const list = (v: unknown, max = 60) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, max) : []);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
const clampTarget = (v: unknown) => Math.max(50, Math.min(MAX_TARGET, Math.round(Number(v) || DEFAULT_TARGET)));

const COUNT_TTL = 120_000;
let counts: { at: number; key: string; value: Record<string, number> } | null = null;
let counting: Promise<Record<string, number>> | null = null;

function categoryCounts(labels: string[]): Promise<Record<string, number>> {
  const key = labels.join("|");
  if (counts && counts.key === key && Date.now() - counts.at < COUNT_TTL) return Promise.resolve(counts.value);
  if (counting) return counting;
  counting = (async () => {
    const out: Record<string, number> = {};
    for (const label of labels) {
      out[label] = await (await masterCompanies()).countDocuments({ categories: label }).maxTimeMS(60_000).catch(() => counts?.value[label] ?? 0);
    }
    counts = { at: Date.now(), key, value: out };
    return out;
  })().finally(() => { counting = null; });
  return counting;
}

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const HarvestJob = await harvestJobs();
  const MasterCompany = await masterCompanies();
  const raw = await HarvestJob.find({}).select("-_id -__v -leaseUntil").sort({ key: 1 }).lean<Array<Record<string, unknown> & { label: string; mode?: string; slices?: unknown[]; day?: string; usedToday?: number }>>();
  // Jobs carry their slice list (can be thousands); the page only needs a summary.
  const today = new Date().toISOString().slice(0, 10);
  const jobs = raw.map(({ slices, ...j }) => (j.mode === "country"
    ? { ...j, usedToday: j.day === today ? j.usedToday || 0 : 0, country: { ...summarise((slices || []) as CountrySlice[]) } }
    : { ...j, category: slices?.length ? summariseCategory(slices as unknown as CategorySlice[], j.totalResults as number | null) : null }));
  const labels = jobs.map((j) => j.label);
  const fresh = counts && counts.key === labels.join("|") ? counts.value : null;
  const total = await MasterCompany.estimatedDocumentCount();
  const perCategory = fresh ?? Object.fromEntries(labels.map((l) => [l, 0]));
  void categoryCounts(labels).catch(() => undefined);
  return NextResponse.json({
    workerEnabled: (process.env.BLITZ_HARVEST || "on").toLowerCase() !== "off",
    keyConfigured: !!(process.env.BLITZ_API_KEY || "").trim(),
    slices: CATEGORY_ROOTS,
    maxTarget: MAX_TARGET,
    master: { total, perCategory },
    jobs,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const HarvestJob = await harvestJobs();
  const action = String(body.action || "");
  const key = slug(String(body.key || ""));
  const keys = body.all === true ? (await HarvestJob.find({}).select("key").lean<Array<{ key: string }>>()).map((j) => j.key) : key ? [key] : [];

  // Create the default categories (Fintech, Payments, SaaS, E-Commerce, D2C, Healthcare, IT Services).
  // Existing jobs keep their progress; only idle ones get the new filters and target.
  if (action === "seed") {
    const countries = list(body.countries, 50);
    const target = clampTarget(body.target);
    let created = 0;
    for (const c of DEFAULT_CATEGORIES) {
      const filters = filtersFor({ ...c, countries });
      const r = await HarvestJob.updateOne({ key: c.key }, { $setOnInsert: { key: c.key, label: c.label, filters, target, status: "idle", updatedBy: actor } }, { upsert: true });
      if (r.upsertedCount) created += 1;
      else await HarvestJob.updateOne({ key: c.key, status: "idle", fetched: 0 }, { $set: { filters, target, updatedBy: actor } });
    }
    return NextResponse.json({ ok: true, created, categories: DEFAULT_CATEGORIES.map((c) => c.key) });
  }

  // Add a country harvest: every company headquartered in one country, any industry.
  // { country: "IN", label?, minEmployees?, dailyCap?, target? }
  if (action === "country") {
    const cc = String(body.country || "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return bad("Enter a 2-letter country code, e.g. IN.");
    const ckey = `country_${cc.toLowerCase()}`;
    const existing = await HarvestJob.findOne({ key: ckey }).select("fetched").lean<{ fetched: number } | null>();
    if (existing && existing.fetched > 0) return bad("A harvest for this country has already fetched companies. Reset it first to change it.");
    const minEmployees = Math.max(1, Math.min(MAX_EMPLOYEES, Math.round(Number(body.minEmployees) || 1)));
    const name = countryName(cc);
    const label = String(body.label || "").trim().slice(0, 60) || `${name} (all companies)`;
    await HarvestJob.updateOne({ key: ckey }, {
      $set: {
        label, mode: "country", country: cc, minEmployees,
        dailyCap: Math.max(1, Math.round(Number(body.dailyCap) || DEFAULT_COUNTRY_DAILY_CAP)),
        target: Math.max(50, Math.min(MAX_COUNTRY_TARGET, Math.round(Number(body.target) || DEFAULT_COUNTRY_TARGET))),
        // Used by Count: the whole country at this minimum size.
        filters: { company: { hq: { country_code: [cc] }, employee_count: { min: minEmployees, max: MAX_EMPLOYEES } } },
        slices: [], updatedBy: actor,
      },
      $setOnInsert: { status: "idle" },
    }, { upsert: true });
    return NextResponse.json({ ok: true, key: ckey });
  }

  // Add or edit one category: { key, label, industries[], keywords[], countries[], target }
  if (action === "upsert") {
    const label = String(body.label || "").trim().slice(0, 60);
    const industries = list(body.industries);
    if (!key || !label || industries.length === 0) return bad("key, label and at least one industry are required.");
    const existing = await HarvestJob.findOne({ key }).select("status fetched").lean<{ status: string; fetched: number } | null>();
    if (existing && existing.fetched > 0) return bad("This category has already fetched companies. Reset it first to change its filters.");
    await HarvestJob.updateOne({ key }, { $set: { label, filters: filtersFor({ industries, keywords: list(body.keywords), countries: list(body.countries, 50) }), target: clampTarget(body.target), updatedBy: actor }, $setOnInsert: { status: "idle" } }, { upsert: true });
    return NextResponse.json({ ok: true });
  }

  if (keys.length === 0) return bad("Pass key, or all: true.");

  // How many companies match, before spending anything. Costs at most 1 Blitz record per category.
  if (action === "probe") {
    const out: Record<string, number | string> = {};
    for (const k of keys) {
      const job = await HarvestJob.findOne({ key: k }).lean<{ filters: Record<string, unknown> } | null>();
      if (!job) { out[k] = "not found"; continue; }
      const { status, json } = await blitzSearch(job.filters, 1, null);
      if (status === 200 && typeof json?.total_results === "number") {
        out[k] = json.total_results;
        await HarvestJob.updateOne({ key: k }, { $set: { totalResults: json.total_results } });
      } else out[k] = `error ${status}: ${json?.message || ""}`.trim();
    }
    return NextResponse.json({ ok: true, totals: out });
  }

  if (action === "start") {
    // Pipeline update so startedAt keeps the first start ($min can't: a stored null sorts below any date).
    const r = await HarvestJob.updateMany(
      // "done" too: a job that finished below its target can continue (e.g. after the slicing change); one with
      // nothing left is marked done again on its first step.
      { key: { $in: keys }, $or: [{ status: { $in: ["idle", "paused", "quota", "error"] } }, { status: "done", $expr: { $lt: ["$fetched", "$target"] } }] },
      [{ $set: { status: "running", error: "", consecutiveErrors: 0, finishedAt: null, updatedBy: actor, startedAt: { $ifNull: ["$startedAt", "$$NOW"] } } }],
      { updatePipeline: true },
    );
    return NextResponse.json({ ok: true, started: r.modifiedCount, note: (process.env.BLITZ_HARVEST || "on").toLowerCase() !== "off" ? "" : "BLITZ_HARVEST=off is set on the server, so nothing will run until it's removed." });
  }

  // Change the target of existing categories, e.g. from 50,000 to 200,000. Categories that stopped because they
  // reached the old target (not those that already got every match) become Paused, so Start harvest picks them up from where they left off.
  // Records a country harvest may spend per UTC day. Raising it wakes a job that was waiting for tomorrow.
  if (action === "dailyCap") {
    const cap = Math.max(1, Math.round(Number(body.dailyCap) || DEFAULT_COUNTRY_DAILY_CAP));
    const r = await HarvestJob.updateMany({ key: { $in: keys }, mode: "country" }, { $set: { dailyCap: cap, sleepUntil: null, updatedBy: actor } });
    return NextResponse.json({ ok: true, updated: r.modifiedCount, dailyCap: cap });
  }

  if (action === "target") {
    const isCountry = keys.length === 1 && !!(await HarvestJob.exists({ key: keys[0], mode: "country" }));
    const target = isCountry ? Math.max(50, Math.min(MAX_COUNTRY_TARGET, Math.round(Number(body.target) || DEFAULT_COUNTRY_TARGET))) : clampTarget(body.target);
    const r = await HarvestJob.updateMany({ key: { $in: keys } }, { $set: { target, updatedBy: actor } });
    const reopened = await HarvestJob.updateMany({ key: { $in: keys }, status: "done", fetched: { $lt: target }, $or: [{ totalResults: null }, { fetched: { $gte: BLITZ_SEARCH_CAP } }, { $expr: { $gt: ["$totalResults", "$fetched"] } }] }, { $set: { status: "paused", finishedAt: null } });
    return NextResponse.json({ ok: true, updated: r.modifiedCount, reopened: reopened.modifiedCount, target });
  }

  if (action === "pause") {
    const r = await HarvestJob.updateMany({ key: { $in: keys }, status: { $in: ["running", "quota"] } }, { $set: { status: "paused", updatedBy: actor } });
    return NextResponse.json({ ok: true, paused: r.modifiedCount });
  }

  // Start a category over from the first page. Companies already stored stay; re-fetching them spends records again.
  if (action === "reset") {
    const fresh = { status: "idle", cursor: null, sliceFetched: 0, fetched: 0, inserted: 0, pages: 0, totalResults: null, error: "", consecutiveErrors: 0, startedAt: null, finishedAt: null, lastPageAt: null, updatedBy: actor };
    const a = await HarvestJob.updateMany({ key: { $in: keys }, status: { $ne: "running" }, mode: { $ne: "country" } }, { $set: { ...fresh, slice: 0, slices: [] } });
    const b = await HarvestJob.updateMany({ key: { $in: keys }, status: { $ne: "running" }, mode: "country" }, { $set: { ...fresh, slices: [], usedToday: 0, sleepUntil: null } });
    return NextResponse.json({ ok: true, reset: a.modifiedCount + b.modifiedCount });
  }

  if (action === "delete") {
    const r = await HarvestJob.deleteMany({ key: { $in: keys }, status: { $ne: "running" } });
    return NextResponse.json({ ok: true, deleted: r.deletedCount });
  }

  return bad("Unknown action");
}
