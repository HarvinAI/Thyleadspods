import { Types } from "mongoose";
import { connectHarvestDB, harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";

// Clean data: moves companies that aren't useful right now out of master_companies into non_relevent_accounts
// (same harvest DB, same _id, the whole document plus `nonRelevant: { reasons, movedAt, movedBy }`). Rules:
//   no_website     - no domain at all
//   social_only    - the "website" is a social / link-in-bio / messaging / short link / Google business page, except
//                    the platform's own company page (LinkedIn's page lists linkedin.com)
//   self_employed  - LinkedIn type Self-Employed or Self-Owned, or Sole Proprietorship with fewer than 10 employees on
//                    LinkedIn (larger "sole proprietorships" are real businesses that picked the type loosely)
//   broken_weak    - the site scan found it dead (DNS fails, connection refused, bad certificate, HTTP 4xx other than
//                    403/429) or parked / for sale, AND the LinkedIn page is weak: no LinkedIn ID, fewer than 5
//                    employees on LinkedIn, or fewer than 50 followers. Sites never scanned yet are left alone.
// Walks master_companies by _id, BATCH at a time. "preview" only counts; "move" copies each matching company to
// non_relevent_accounts and deletes it from master_companies only once the copy is there. The Solr sync's change
// stream removes deleted companies from search. The harvest and the workforce sweep skip LinkedIn URLs already in
// non_relevent_accounts (storeCompanies), so moved companies aren't added back.
// State lives in harvest_meta (_id "data_clean"); a short lease keeps two servers from walking at once.
// DATA_CLEAN=off on the server switches the worker off.

const META = "harvest_meta";
const META_ID = "data_clean";
export const NON_RELEVANT = "non_relevent_accounts";
const BATCH = 2000;
const LEASE_MS = 60_000;

export const dataCleanEnabled = () => (process.env.DATA_CLEAN || "on").toLowerCase() !== "off";

export const CLEAN_REASONS = ["no_website", "social_only", "self_employed", "broken_weak"] as const;
export type CleanReason = (typeof CLEAN_REASONS)[number];

// Not a company website: social networks, link-in-bio pages, messaging links, URL shorteners, Google business pages.
// A subdomain counts too (m.facebook.com, api.whatsapp.com). Bare google.com is listed because thousands of pages
// put it as their website; Google's own pages are kept by the platform check in cleanReasons.
export const SOCIAL_SITES = [
  "facebook.com", "fb.com", "fb.me", "instagram.com", "linkedin.com", "lnkd.in", "twitter.com", "x.com", "youtube.com", "youtu.be",
  "tiktok.com", "pinterest.com", "snapchat.com", "threads.net", "reddit.com", "tumblr.com", "vk.com", "quora.com",
  "t.me", "telegram.me", "wa.me", "whatsapp.com", "wa.link",
  "linktr.ee", "bio.link", "beacons.ai", "linkin.bio", "taplink.cc", "campsite.bio", "solo.to", "about.me", "lnk.bio", "msha.ke",
  "bit.ly", "bitly.com", "tinyurl.com", "goo.gl", "t.co", "rebrand.ly", "cutt.ly",
  "business.site", "negocio.site", "g.page", "maps.app.goo.gl", "google.com",
];
const SOCIAL = new Set(SOCIAL_SITES);
const socialMatch = (domain: string) => {
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i += 1) { const d = parts.slice(i).join("."); if (SOCIAL.has(d)) return d; }
  return "";
};
const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
// The platform's own page: its LinkedIn URL slug or name is the platform's brand (linkedin.com/company/linkedin,
// "Google", "Linktree" for linktr.ee). Exact match only, so "Bitwise Solutions" listing bit.ly is still moved.
const ALIASES: Record<string, string[]> = { linktr: ["linktree"], wa: ["whatsapp"], fb: ["facebook", "meta"], x: ["twitter", "x"], t: ["telegram"], youtu: ["youtube"], lnkd: ["linkedin"], bitly: ["bitly"], bit: ["bitly"] };
const isPlatformItself = (site: string, r: Row) => {
  const brand = squash(site.split(".")[0]);
  const names = new Set([brand, ...(ALIASES[brand] || [])].filter((x) => x.length >= 2));
  const slug = squash((String(r.linkedinUrl || "").match(/\/company\/([^/?#]+)/i) || [])[1] || "");
  return names.has(slug) || names.has(squash(String(r.name || "")));
};
const SELF_EMPLOYED = /^(self[- ]employed|self[- ]owned)$/i;
const SOLE_PROPRIETOR = /^sole proprietorship$/i;
const SOLE_PROPRIETOR_MAX = 10;
const MIN_LINKEDIN_EMPLOYEES = 5;
const MIN_FOLLOWERS = 50;

type Row = {
  _id: Types.ObjectId; domain?: string; name?: string; linkedinUrl?: string; type?: string; linkedinId?: number | null; employeesOnLinkedin?: number | null; followers?: number | null;
  tech?: { status?: string }; site?: { parked?: boolean };
};
const FIELDS = "domain name linkedinUrl type linkedinId employeesOnLinkedin followers tech.status site.parked";

export function cleanReasons(r: Row): CleanReason[] {
  const out: CleanReason[] = [];
  const domain = String(r.domain || "").trim().toLowerCase();
  const social = domain ? socialMatch(domain) : "";
  const socialOnly = !!social && !isPlatformItself(social, r);
  if (!domain) out.push("no_website");
  else if (socialOnly) out.push("social_only");
  const type = String(r.type || "").trim();
  if (SELF_EMPLOYED.test(type) || (SOLE_PROPRIETOR.test(type) && (r.employeesOnLinkedin ?? 0) < SOLE_PROPRIETOR_MAX)) out.push("self_employed");
  if (domain && !social && (r.tech?.status === "dead" || r.site?.parked === true)) {
    const weak = !r.linkedinId || (r.employeesOnLinkedin ?? 0) < MIN_LINKEDIN_EMPLOYEES || (r.followers ?? 0) < MIN_FOLLOWERS;
    if (weak) out.push("broken_weak");
  }
  return out;
}

type Counts = Partial<Record<CleanReason | "matched" | "moved", number>>;
export type CleanState = {
  status: "idle" | "running" | "paused" | "done";
  mode: "preview" | "move";
  lastId: Types.ObjectId | null;
  total: number; scanned: number; counts: Counts;
  startedAt: Date | null; finishedAt: Date | null; lastStepAt: Date | null;
  lockUntil: Date | null; updatedBy: string; error: string;
};
const EMPTY: CleanState = { status: "idle", mode: "preview", lastId: null, total: 0, scanned: 0, counts: {}, startedAt: null, finishedAt: null, lastStepAt: null, lockUntil: null, updatedBy: "", error: "" };

async function db() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db;
}
const meta = async () => (await db()).collection<CleanState & { _id: string }>(META);
export const nonRelevant = async () => (await db()).collection(NON_RELEVANT);

async function load(): Promise<CleanState> {
  const doc = await (await meta()).findOne({ _id: META_ID });
  const { _id, ...rest } = { ...EMPTY, ...(doc || {}), _id: META_ID };
  void _id;
  return rest as CleanState;
}

let indexed = false;
async function ensureIndexes() {
  if (indexed) return;
  const col = await nonRelevant();
  await col.createIndex({ linkedinUrl: 1 }, { unique: true, sparse: true });
  await col.createIndex({ "nonRelevant.reasons": 1, "nonRelevant.movedAt": -1 });
  indexed = true;
}

// LinkedIn URLs (from the given list) that were moved to non_relevent_accounts. Used by storeCompanies.
export async function movedLinkedinUrls(urls: string[]): Promise<Set<string>> {
  if (!urls.length || !harvestDbConfigured()) return new Set();
  const rows = await (await nonRelevant()).find({ linkedinUrl: { $in: urls } }, { projection: { linkedinUrl: 1 } }).toArray();
  return new Set(rows.map((r) => String(r.linkedinUrl)));
}

// ---------- status / control ----------

export async function cleanStatus() {
  const st = await load();
  const [moved, master] = await Promise.all([
    nonRelevant().then((c) => c.estimatedDocumentCount()),
    masterCompanies().then((M) => M.estimatedDocumentCount()),
  ]);
  const { lastId, lockUntil, ...rest } = st;
  void lastId; void lockUntil;
  return {
    enabled: dataCleanEnabled(), nonRelevantTotal: moved, masterTotal: master,
    rules: { socialSites: SOCIAL_SITES, minLinkedinEmployees: MIN_LINKEDIN_EMPLOYEES, minFollowers: MIN_FOLLOWERS, soleProprietorMax: SOLE_PROPRIETOR_MAX },
    state: rest,
  };
}

// Starts a new walk from the first company. "preview" counts only; "move" moves.
export async function startClean(actor: string, mode: "preview" | "move") {
  const M = await masterCompanies();
  const total = await M.estimatedDocumentCount();
  await (await meta()).updateOne({ _id: META_ID }, {
    $set: { ...EMPTY, status: "running", mode, total, startedAt: new Date(), updatedBy: actor },
  }, { upsert: true });
}
export async function pauseClean(actor: string) {
  await (await meta()).updateOne({ _id: META_ID }, { $set: { status: "paused", updatedBy: actor } });
}
export async function resumeClean(actor: string): Promise<string> {
  const st = await load();
  if (st.status !== "paused") return "Nothing to resume.";
  await (await meta()).updateOne({ _id: META_ID }, { $set: { status: "running", error: "", updatedBy: actor } });
  return "";
}

// ---------- loop ----------

async function claim(): Promise<boolean> {
  const now = new Date();
  const r = await (await meta()).findOneAndUpdate(
    { _id: META_ID, status: "running", $or: [{ lockUntil: null }, { lockUntil: { $exists: false } }, { lockUntil: { $lt: now } }] },
    { $set: { lockUntil: new Date(now.getTime() + LEASE_MS) } },
  );
  return !!r;
}

// One batch: read BATCH companies after the cursor, find the ones to clean, and (in move mode) move them.
export async function cleanStep(): Promise<number> {
  if (!harvestDbConfigured()) return 60_000;
  const st = await load();
  if (st.status !== "running") return 10_000;
  if (!(await claim())) return 5_000;
  const m = await meta();
  try {
    const M = await masterCompanies();
    const q = st.lastId ? { _id: { $gt: st.lastId } } : {};
    const rows = await M.find(q).sort({ _id: 1 }).limit(BATCH).select(FIELDS).lean<Row[]>();
    if (!rows.length) {
      await m.updateOne({ _id: META_ID }, { $set: { status: "done", finishedAt: new Date(), lastStepAt: new Date(), lockUntil: null } });
      return 10_000;
    }
    const hits = rows.map((r) => ({ id: r._id, reasons: cleanReasons(r) })).filter((h) => h.reasons.length);
    const inc: Record<string, number> = { scanned: rows.length, "counts.matched": hits.length };
    for (const h of hits) for (const reason of h.reasons) inc[`counts.${reason}`] = (inc[`counts.${reason}`] || 0) + 1;

    if (st.mode === "move" && hits.length) {
      await ensureIndexes();
      const col = await nonRelevant();
      const reasonsOf = new Map(hits.map((h) => [String(h.id), h.reasons]));
      const ids = hits.map((h) => h.id);
      const docs = await M.collection.find({ _id: { $in: ids } }).toArray();
      const movedAt = new Date();
      if (docs.length) {
        try {
          await col.insertMany(docs.map((d) => ({ ...d, nonRelevant: { reasons: reasonsOf.get(String(d._id)) || [], movedAt, movedBy: st.updatedBy } })), { ordered: false });
        } catch (e) {
          // Duplicates (already copied by an earlier, interrupted batch) are fine; anything else stops the run.
          const err = e as { code?: number; writeErrors?: Array<{ code?: number; err?: { code?: number } }> };
          const errs = err.writeErrors || [];
          const onlyDup = err.code === 11000 || (errs.length > 0 && errs.every((w) => (w.code ?? w.err?.code) === 11000));
          if (!onlyDup) throw e;
        }
      }
      // Delete only what is safely in non_relevent_accounts.
      const copied = (await col.find({ _id: { $in: ids } }, { projection: { _id: 1 } }).toArray()).map((d) => d._id);
      if (copied.length) {
        const del = await M.collection.deleteMany({ _id: { $in: copied } });
        inc["counts.moved"] = del.deletedCount || 0;
      }
    }
    await m.updateOne({ _id: META_ID }, { $set: { lastId: rows[rows.length - 1]._id, lastStepAt: new Date(), error: "", lockUntil: null }, $inc: inc });
    return st.mode === "move" && hits.length ? 300 : 100;
  } catch (e) {
    await m.updateOne({ _id: META_ID }, { $set: { error: e instanceof Error ? e.message.slice(0, 300) : String(e), lockUntil: null } }).catch(() => undefined);
    return 30_000;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let started = false;
export function startDataCleanWorker() {
  if (started) return;
  started = true;
  void (async () => {
    for (;;) {
      let wait = 10_000;
      try {
        wait = await cleanStep();
      } catch (e) {
        console.error("[data-clean]", e instanceof Error ? e.message : e);
        wait = 30_000;
      }
      await sleep(wait);
    }
  })();
}
