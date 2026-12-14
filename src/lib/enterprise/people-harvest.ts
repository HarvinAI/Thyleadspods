import { Types } from "mongoose";
import { harvestDbConfigured } from "@/lib/harvest-db";
import { financePeople, peopleHarvestJobs } from "@/lib/models/people-harvest";
import { masterCompanies } from "@/lib/models/master-company";
import { normalizeDomain } from "@/lib/accounts-domain";
import { canonicalLinkedin } from "@/lib/enterprise/blitz-harvest";

// People Harvest: finds people with the uploaded titles at the companies in master_companies headquartered in one
// country. Companies are taken biggest first (employees on LinkedIn), 50 at a time, and each batch is one Blitz
// People Search (POST /v2/search/people) with those 50 company LinkedIn URLs and up to 50 titles. More than 50
// titles of one priority means one search per title group for every batch. Priorities run one after another. Each person returned uses one Blitz record; a batch
// where nobody matches uses none. Companies without an employee count on LinkedIn are skipped.

const SEARCH_URL = "https://api.blitz-api.ai/v2/search/people";
const PAGE = 50;
export const TITLES_PER_QUERY = 50;
export const COMPANIES_PER_QUERY = 50;
export const PEOPLE_JOB_KEY = "people_harvest";
const MAX_CONSECUTIVE_ERRORS = 5;
const LEASE_MS = 60_000;
const IDLE_MS = 15_000;
// Titles that are never wanted, whatever was uploaded.
const NOISE = ["intern", "internship", "trainee", "student", "apprentice"];

const rps = () => Math.max(0.2, Math.min(25, Number(process.env.PEOPLE_HARVEST_RPS) || 3));
const reserve = () => Math.max(0, Number(process.env.BLITZ_HARVEST_RESERVE) || 20_000);
const apiKey = () => (process.env.BLITZ_API_KEY || "").trim();

export type BatchCompany = { id: string; url: string; lid: number | null; domain: string; name: string; emp: number };
type After = { emp: number; id: string } | null;

type BlitzPerson = {
  first_name?: string; last_name?: string; full_name?: string; headline?: string; linkedin_url?: string; connections_count?: number; profile_picture_url?: string;
  location?: { city?: string | null; state_code?: string | null; country_code?: string | null } | null;
  experiences?: Array<{ company_name?: string; job_title?: string; company_linkedin_url?: string; company_linkedin_id?: number; company_domain?: string; job_start_date?: string; job_is_current?: boolean; job_location?: string }>;
};
type SearchResponse = {
  total_results?: number; results?: Array<BlitzPerson | { person?: BlitzPerson }>; cursor?: string | null;
  fair_usage?: { records_used?: number; records_remaining?: number; next_reset_at?: string };
  message?: string; errors?: Array<{ field?: string; message?: string }>;
};

// Titles run in priority order: every company is searched for the P1 titles, then again for P2, and so on.
// The priority comes from the title file's collection_priority (or priority) column; titles without one go last.
export function priorityOf(meta?: Record<string, unknown> | null): string {
  return String(meta?.collection_priority ?? meta?.priority ?? "").trim().toUpperCase().slice(0, 20);
}
export function comparePriority(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const na = Number((a.match(/\d+/) || [])[0]), nb = Number((b.match(/\d+/) || [])[0]);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a.localeCompare(b);
}
export const priorityLabel = (p: string) => p || "No priority";

export type Phase = { priority: string; titles: string[]; companiesDone: number; companiesWithPeople: number; fetched: number; inserted: number; done: boolean };
export function phasesFor(rows: Array<{ title: string; priority: string }>, only?: string[] | null): Phase[] {
  const by = new Map<string, string[]>();
  for (const r of rows) {
    if (only && !only.includes(r.priority)) continue;
    by.set(r.priority, [...(by.get(r.priority) || []), r.title]);
  }
  return Array.from(by.keys()).sort(comparePriority).map((priority) => ({ priority, titles: by.get(priority)!, companiesDone: 0, companiesWithPeople: 0, fetched: 0, inserted: 0, done: false }));
}

export function titleGroups(titles: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < titles.length; i += TITLES_PER_QUERY) out.push(titles.slice(i, i + TITLES_PER_QUERY));
  return out;
}

// The companies the job walks: headquartered in the country, with at least `min` employees on LinkedIn.
export const companyFilter = (country: string, min: number) => ({ "hq.countryCode": country, employeesOnLinkedin: { $gte: Math.max(0, min) } });

export function peopleFilters(batch: BatchCompany[], titles: string[]): Record<string, unknown> {
  return { company: { linkedin_url: batch.map((c) => c.url) }, people: { job_title: { include: titles, exclude: NOISE } } };
}

// Next 50 companies after `after`, biggest first; ties in employee count go by _id. Uses the
// { hq.countryCode, employeesOnLinkedin: -1, _id } index.
export async function nextBatch(country: string, min: number, after: After): Promise<BatchCompany[]> {
  const MC = await masterCompanies();
  const base = companyFilter(country, min);
  const q = after
    ? { ...base, $or: [{ employeesOnLinkedin: { $lt: after.emp } }, { employeesOnLinkedin: after.emp, _id: { $gt: new Types.ObjectId(after.id) } }] }
    : base;
  const docs = await MC.find(q).sort({ employeesOnLinkedin: -1, _id: 1 }).limit(COMPANIES_PER_QUERY)
    .select("linkedinUrl linkedinId domain name employeesOnLinkedin").lean<Array<{ _id: Types.ObjectId; linkedinUrl: string; linkedinId?: number | null; domain?: string; name?: string; employeesOnLinkedin?: number | null }>>();
  return docs.map((d) => ({ id: String(d._id), url: d.linkedinUrl, lid: typeof d.linkedinId === "number" ? d.linkedinId : null, domain: d.domain || "", name: d.name || "", emp: d.employeesOnLinkedin ?? 0 }));
}

export async function blitzPeopleSearch(filters: Record<string, unknown>, maxResults: number, cursor: string | null) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const r = await fetch(SEARCH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey() },
      body: JSON.stringify({ ...filters, max_results: Math.max(1, Math.min(PAGE, maxResults)), ...(cursor ? { cursor } : {}) }),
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

const txt = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const personUrl = (u: string) => {
  const s = String(u || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^[a-z]{2,3}\.linkedin/, "www.linkedin").replace(/^linkedin\.com/, "www.linkedin.com").split(/[?#]/)[0].replace(/\/+$/, "");
  return /^www\.linkedin\.com\/in\/[^/]+$/.test(s) ? `https://${s}` : "";
};

// Saves the people and returns how many were new, and which batch companies had someone.
export async function storePeople(rows: SearchResponse["results"], titles: string[], country: string, batch: BatchCompany[], priority = ""): Promise<{ inserted: number; companies: Set<string> }> {
  const now = new Date();
  const ops: Array<Record<string, unknown>> = [];
  const companies = new Set<string>();
  const byUrl = new Map(batch.map((c) => [canonicalLinkedin(c.url), c]));
  const byLid = new Map(batch.filter((c) => c.lid != null).map((c) => [c.lid as number, c]));
  const keys = titles.map((t) => ({ t, k: t.replace(/[[\]]/g, "").toLowerCase() }));
  for (const raw of rows || []) {
    const p = ((raw as { person?: BlitzPerson }).person || raw) as BlitzPerson;
    const linkedinUrl = personUrl(p.linkedin_url || "");
    if (!linkedinUrl) continue;
    const exps = p.experiences || [];
    // The matched position is one of the batch companies; prefer the current one.
    const ofBatch = (e: (typeof exps)[number]) => byUrl.get(canonicalLinkedin(e.company_linkedin_url || "")) || (typeof e.company_linkedin_id === "number" ? byLid.get(e.company_linkedin_id) : undefined);
    const job = exps.find((e) => e.job_is_current && ofBatch(e)) || exps.find((e) => ofBatch(e)) || exps.find((e) => e.job_is_current) || exps[0] || {};
    const master = ofBatch(job);
    if (master) companies.add(master.id);
    const title = txt(job.job_title, 200);
    const matched = keys.filter((x) => title.toLowerCase().includes(x.k)).map((x) => x.t);
    ops.push({
      updateOne: {
        filter: { linkedinUrl },
        update: {
          $set: {
            name: txt(p.full_name || `${p.first_name || ""} ${p.last_name || ""}`, 200), firstName: txt(p.first_name, 100), lastName: txt(p.last_name, 100),
            headline: txt(p.headline, 400), title, connections: typeof p.connections_count === "number" ? p.connections_count : null, photo: txt(p.profile_picture_url, 600),
            location: { city: txt(p.location?.city, 120), state: txt(p.location?.state_code, 60), countryCode: txt(p.location?.country_code, 3).toUpperCase() },
            company: {
              name: txt(master?.name || job.company_name, 200), linkedinUrl: master?.url || canonicalLinkedin(job.company_linkedin_url || ""),
              linkedinId: master?.lid ?? (typeof job.company_linkedin_id === "number" ? job.company_linkedin_id : null), domain: master?.domain || normalizeDomain(job.company_domain || ""),
            },
            masterCompanyId: master ? new Types.ObjectId(master.id) : null,
            jobStart: txt(job.job_start_date, 20), jobLocation: txt(job.job_location, 200), hqCountry: country, lastSeenAt: now,
          },
          $addToSet: { ...(matched.length ? { matchedTitles: { $each: matched } } : {}), priorities: priority || "NONE" },
          $setOnInsert: { firstSeenAt: now, source: "blitz_people_search" },
        },
        upsert: true,
      },
    });
  }
  if (!ops.length) return { inserted: 0, companies };
  const Person = await financePeople();
  const res = await Person.bulkWrite(ops as Parameters<typeof Person.bulkWrite>[0], { ordered: false });
  return { inserted: res.upsertedCount || 0, companies };
}

type JobDoc = {
  key: string; country: string; minEmployees: number; titles: string[]; status: string; target: number; dailyCap: number; day?: string; usedToday?: number;
  companiesTotal?: number | null; companiesDone: number; companiesWithPeople: number; after: After; batch: BatchCompany[]; batchHits?: string[]; group: number; cursor: string | null; phases?: Phase[]; phase?: number;
  fetched: number; inserted: number; pages: number; consecutiveErrors: number;
};

const utcDay = () => new Date().toISOString().slice(0, 10);
const nextUtcMidnight = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d; };

async function failure(job: JobDoc, status: number, json: SearchResponse | null): Promise<number> {
  const coll = (await peopleHarvestJobs()).collection;
  const wait = 1000 / rps();
  if (status === 402) { await coll.updateOne({ key: job.key }, { $set: { status: "quota", error: `Paused: Blitz records for this cycle are used up. ${json?.message || ""}`.trim() } }); return wait; }
  if (status === 429) return 5_000;
  if (status === 401 || status === 403) { await coll.updateOne({ key: job.key }, { $set: { status: "error", error: "Blitz rejected the API key (BLITZ_API_KEY)." } }); return wait; }
  if (status === 400 || status === 422) {
    const detail = (json?.errors || []).map((e) => `${e.field || ""}: ${e.message || ""}`).join("; ");
    await coll.updateOne({ key: job.key }, { $set: { status: "error", error: `Blitz refused the request (${status}): ${json?.message || ""}${detail ? ` ${detail}` : ""}`.trim() } });
    return wait;
  }
  const errors = job.consecutiveErrors + 1;
  await coll.updateOne({ key: job.key }, { $set: { consecutiveErrors: errors, error: `${status || "network"}: ${json?.message || "Blitz error"}`, ...(errors >= MAX_CONSECUTIVE_ERRORS ? { status: "error" } : {}) } });
  return Math.min(60_000, 2_000 * 2 ** errors);
}

export async function peopleStep(job: JobDoc): Promise<number> {
  const coll = (await peopleHarvestJobs()).collection;
  const wait = 1000 / rps();
  const day = utcDay();
  const usedToday = job.day === day ? job.usedToday || 0 : 0;
  if (usedToday >= job.dailyCap) {
    await coll.updateOne({ key: job.key }, { $set: { day, usedToday, sleepUntil: nextUtcMidnight(), error: "" } });
    return 0;
  }
  const leftForTarget = job.target - job.fetched;
  if (leftForTarget <= 0) {
    await coll.updateOne({ key: job.key }, { $set: { status: "done", finishedAt: new Date(), sleepUntil: null } });
    return 0;
  }
  if (typeof job.companiesTotal !== "number") {
    const total = await (await masterCompanies()).countDocuments(companyFilter(job.country, job.minEmployees)).maxTimeMS(120_000).catch(() => null);
    if (typeof total === "number") await coll.updateOne({ key: job.key }, { $set: { companiesTotal: total } });
  }
  const phases = job.phases?.length ? job.phases : [{ priority: "", titles: job.titles, companiesDone: 0, companiesWithPeople: 0, fetched: 0, inserted: 0, done: false }];
  const ph = Math.min(job.phase || 0, phases.length - 1);
  const groups = titleGroups(phases[ph].titles);
  let batch = job.batch || [];
  if (!batch.length) {
    batch = await nextBatch(job.country, job.minEmployees, job.after);
    if (!batch.length) {
      // Every company searched for this priority: start the next one from the biggest company again.
      const last = ph + 1 >= phases.length;
      await coll.updateOne({ key: job.key }, { $set: {
        [`phases.${ph}.done`]: true,
        ...(last ? { status: "done", finishedAt: new Date(), sleepUntil: null }
          : { phase: ph + 1, after: null, batch: [], batchHits: [], group: 0, cursor: null, companiesDone: 0, companiesWithPeople: 0 }),
      } });
      return last ? 0 : wait;
    }
    await coll.updateOne({ key: job.key }, { $set: { batch, batchHits: [], group: 0, cursor: null } });
  }
  const group = Math.min(job.group || 0, groups.length - 1);
  const titles = groups[group] || [];
  const room = Math.max(1, Math.min(job.dailyCap - usedToday, leftForTarget));
  const { status, json } = await blitzPeopleSearch(peopleFilters(batch, titles), Math.min(PAGE, room), job.batch?.length ? job.cursor : null);
  if (status !== 200 || !json) return failure(job, status, json);

  const rows = json.results || [];
  const { inserted, companies } = await storePeople(rows, titles, job.country, batch, phases[ph].priority);
  const seen = new Set<string>([...(job.batchHits || []), ...companies]);
  const set: Record<string, unknown> = {
    fetched: job.fetched + rows.length, pages: job.pages + 1, inserted: job.inserted + inserted, consecutiveErrors: 0, error: "", lastPageAt: new Date(),
    day, usedToday: usedToday + rows.length, sleepUntil: null, batchHits: Array.from(seen),
    ...(job.phases?.length ? { [`phases.${ph}.fetched`]: (phases[ph].fetched || 0) + rows.length, [`phases.${ph}.inserted`]: (phases[ph].inserted || 0) + inserted } : {}),
  };
  const next = json.cursor || null;
  if (next && rows.length > 0) set.cursor = next;
  else if (group + 1 < groups.length) Object.assign(set, { group: group + 1, cursor: null });
  else {
    // Batch finished: move past its last company.
    const last = batch[batch.length - 1];
    Object.assign(set, {
      after: { emp: last.emp, id: last.id }, batch: [], group: 0, cursor: null, batchHits: [],
      companiesDone: job.companiesDone + batch.length, companiesWithPeople: job.companiesWithPeople + seen.size,
      ...(job.phases?.length ? { [`phases.${ph}.companiesDone`]: job.companiesDone + batch.length, [`phases.${ph}.companiesWithPeople`]: job.companiesWithPeople + seen.size } : {}),
    });
  }
  await coll.updateOne({ key: job.key }, { $set: set });
  const left = json.fair_usage?.records_remaining;
  if (typeof left === "number" && left < reserve()) {
    await coll.updateOne({ key: job.key }, { $set: { status: "quota", error: `Paused: Blitz has ${left.toLocaleString()} records left this cycle (reserve ${reserve().toLocaleString()} is kept for live lists).${json.fair_usage?.next_reset_at ? ` Resets ${json.fair_usage.next_reset_at}.` : ""}` } });
  }
  return wait;
}

async function claimNext(): Promise<JobDoc | null> {
  const Job = await peopleHarvestJobs();
  const now = new Date();
  return Job.findOneAndUpdate(
    { status: "running", $and: [{ $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] }, { $or: [{ sleepUntil: null }, { sleepUntil: { $lt: now } }] }] },
    { $set: { leaseUntil: new Date(now.getTime() + LEASE_MS) } },
    { sort: { lastPageAt: 1 }, new: true },
  ).lean<JobDoc | null>();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let started = false;

export function startPeopleHarvestWorker() {
  if (started) return;
  started = true;
  void (async () => {
    for (;;) {
      let wait = IDLE_MS;
      try {
        if (!apiKey() || !harvestDbConfigured()) { await sleep(IDLE_MS * 4); continue; }
        const job = await claimNext();
        if (job) {
          try { wait = await peopleStep(job); } finally { await (await peopleHarvestJobs()).updateOne({ key: job.key }, { $set: { leaseUntil: null } }); }
        }
      } catch (e) {
        console.error("[people-harvest]", e instanceof Error ? e.message : e);
      }
      await sleep(wait);
    }
  })();
}
