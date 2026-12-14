import { NextRequest, NextResponse } from "next/server";
import { actorRole } from "@/lib/execution/access";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { financePeople, financeTitles, peopleHarvestJobs } from "@/lib/models/people-harvest";
import { COMPANIES_PER_QUERY, PEOPLE_JOB_KEY, comparePriority, phasesFor, priorityOf, titleGroups, type Phase } from "@/lib/enterprise/people-harvest";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const NO_DB = "People Harvest has no database configured yet. Set HARVEST_MONGO_URI on the server and restart.";
const MAX_TITLES = 5_000;
const MAX_TARGET = 20_000_000;
const clamp = (v: unknown, lo: number, hi: number, dflt: number) => Math.max(lo, Math.min(hi, Math.round(Number(v) || dflt)));
const cleanTitle = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
const cleanMeta = (v: unknown): Record<string, string> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 40)) {
    const key = k.toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 60);
    const val = String(x ?? "").trim().slice(0, 1000);
    if (key && !key.startsWith("_") && val) out[key] = val;
  }
  return out;
};

// Saved titles in priority order (P1 first, no priority last), upload order within a priority.
async function titlesNow(): Promise<Array<{ title: string; priority: string }>> {
  const T = await financeTitles();
  const rows = (await T.find({}).sort({ createdAt: 1, _id: 1 }).select("title meta").lean<Array<{ title: string; meta?: Record<string, unknown> }>>())
    .map((t) => ({ title: t.title, priority: priorityOf(t.meta) }));
  return rows.map((r, i) => ({ r, i })).sort((a, b) => comparePriority(a.r.priority, b.r.priority) || a.i - b.i).map((x) => x.r);
}

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const titles = await titlesNow();
  const Job = await peopleHarvestJobs();
  const raw = await Job.findOne({ key: PEOPLE_JOB_KEY }).select("-_id -__v -leaseUntil").lean<Record<string, unknown> & { batch?: Array<{ name?: string; emp?: number }>; batchHits?: string[]; titles?: string[]; phases?: Phase[]; day?: string; usedToday?: number }>();
  const current = phasesFor(titles);
  const today = new Date().toISOString().slice(0, 10);
  const job = raw ? (() => {
    const { batch, batchHits: _hits, titles: jobTitles, phases, ...rest } = raw;
    void _hits;
    // Changed: a priority this job runs now has a different title list than the saved one.
    const changed = (phases || []).some((p) => (current.find((c) => c.priority === p.priority)?.titles || []).join("\n") !== p.titles.join("\n"));
    const phaseList = (phases || []).map(({ titles: t, ...p }) => ({ ...p, titleCount: t.length, queries: titleGroups(t).length }));
    const now = batch?.length ? `${batch[0].name || "?"} (${(batch[0].emp ?? 0).toLocaleString("en-IN")} employees) and ${batch.length - 1} more` : "";
    return { ...rest, phases: phaseList, titleCount: (jobTitles || []).length, titlesChanged: changed, usedToday: rest.day === today ? rest.usedToday || 0 : 0, current: now };
  })() : null;
  const people = await (await financePeople()).estimatedDocumentCount();
  return NextResponse.json({
    keyConfigured: !!(process.env.BLITZ_API_KEY || "").trim(),
    workerEnabled: (process.env.PEOPLE_HARVEST || "on").toLowerCase() !== "off",
    titles, priorities: current.map((p) => ({ priority: p.priority, count: p.titles.length, queries: titleGroups(p.titles).length })),
    companiesPerQuery: COMPANIES_PER_QUERY, people, job,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return bad("Forbidden", 403);
  if (!harvestDbConfigured()) return bad(NO_DB, 503);
  const action = String(body.action || "");
  const T = await financeTitles();
  const Job = await peopleHarvestJobs();

  if (action === "upload") {
    // Each item is a title, or { title, meta } with the file's other columns.
    const incoming = (Array.isArray(body.titles) ? body.titles : []).map((v) => {
      const o = (v && typeof v === "object" ? v : { title: v }) as { title?: unknown; meta?: unknown };
      return { title: cleanTitle(o.title), meta: cleanMeta(o.meta) };
    }).filter((x) => x.title);
    const seen = new Set<string>();
    const rows = incoming.filter((x) => { const k = x.title.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    const titles = rows.map((x) => x.title);
    if (!titles.length) return bad("The file has no titles. Put them in a column named search_title (or Title), or in the first column.");
    const keys = titles.map((t) => t.toLowerCase());
    const replace = body.replace === true;
    const after = replace ? titles.length : (await T.countDocuments({})) + titles.length - (await T.countDocuments({ key: { $in: keys } }));
    if (after > MAX_TITLES) return bad(`That would make ${after.toLocaleString()} titles. Keep the list at ${MAX_TITLES.toLocaleString()} or fewer.`);
    if (replace) await T.deleteMany({});
    const res = await T.bulkWrite(rows.map(({ title, meta }) => ({
      updateOne: { filter: { key: title.toLowerCase() }, update: { $set: { title, meta }, $setOnInsert: { key: title.toLowerCase(), uploadedBy: actor } }, upsert: true },
    })), { ordered: false });
    const total = await T.countDocuments({});
    return NextResponse.json({ ok: true, added: res.upsertedCount || 0, updated: titles.length - (res.upsertedCount || 0), total });
  }

  if (action === "deleteTitle") {
    const t = cleanTitle(body.title);
    await T.deleteOne({ key: t.toLowerCase() });
    return NextResponse.json({ ok: true });
  }

  if (action === "clearTitles") {
    const r = await T.deleteMany({});
    return NextResponse.json({ ok: true, deleted: r.deletedCount || 0 });
  }

  // Start from the beginning with the titles saved now. Records already used are not refunded; people found
  // before stay in finance_people.
  if (action === "start") {
    const all = await titlesNow();
    if (!all.length) return bad("Upload titles first.");
    const only = Array.isArray(body.priorities) ? body.priorities.map((p) => String(p ?? "").trim().toUpperCase()) : null;
    const phases = phasesFor(all, only);
    if (!phases.length) return bad("Pick at least one priority.");
    const titles = phases.flatMap((p) => p.titles);
    const country = String(body.country || "IN").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) return bad("Enter a 2-letter country code, e.g. IN.");
    const target = clamp(body.target, 50, MAX_TARGET, 100_000);
    const dailyCap = clamp(body.dailyCap, 50, 5_000_000, 10_000);
    const minEmployees = clamp(body.minEmployees, 1, 100_000, 1);
    const now = new Date();
    await Job.updateOne({ key: PEOPLE_JOB_KEY }, {
      $set: {
        key: PEOPLE_JOB_KEY, country, minEmployees, titles, phases, phase: 0, status: "running", target, dailyCap,
        companiesTotal: null, companiesDone: 0, companiesWithPeople: 0, after: null, batch: [], batchHits: [], group: 0, cursor: null, fetched: 0, inserted: 0, pages: 0, consecutiveErrors: 0, error: "", day: "", usedToday: 0, sleepUntil: null,
        startedAt: now, lastPageAt: null, finishedAt: null, leaseUntil: null, updatedBy: actor,
      },
    }, { upsert: true });
    return NextResponse.json({ ok: true });
  }

  if (action === "pause" || action === "resume") {
    const job = await Job.findOne({ key: PEOPLE_JOB_KEY }).select("status").lean<{ status: string } | null>();
    if (!job) return bad("Nothing to " + action + " yet.");
    await Job.updateOne({ key: PEOPLE_JOB_KEY }, { $set: action === "pause" ? { status: "paused" } : { status: "running", error: "", consecutiveErrors: 0, sleepUntil: null, updatedBy: actor } });
    return NextResponse.json({ ok: true });
  }

  if (action === "limits") {
    const set: Record<string, unknown> = { updatedBy: actor };
    if (body.target != null) set.target = clamp(body.target, 50, MAX_TARGET, 100_000);
    if (body.dailyCap != null) { set.dailyCap = clamp(body.dailyCap, 50, 5_000_000, 10_000); set.sleepUntil = null; }
    const r = await Job.updateOne({ key: PEOPLE_JOB_KEY }, { $set: set });
    if (!r.matchedCount) return bad("Start the harvest first.");
    // A job stopped by its target can go on once the target is raised (if companies are left, it runs; if not, it ends again).
    if (set.target) await Job.updateOne({ key: PEOPLE_JOB_KEY, status: "done", $expr: { $lt: ["$fetched", "$target"] } }, { $set: { status: "paused" } });
    return NextResponse.json({ ok: true });
  }

  return bad("Unknown action.");
}
