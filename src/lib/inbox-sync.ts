import { connectDB } from "@/lib/mongodb";
import { isUntrackedSender } from "@/lib/inbox-untracked";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import InboxSyncState from "@/lib/models/inbox-sync-state";
import {
  fetchAllCampaigns,
  fetchCampaign,
  fetchCampaignLeads,
  fetchLead,
  fetchLeadInCampaign,
  fetchLeadMessageHistory,
  fetchLeadCategories,
  invalidateSmartleadCache,
  type SmartleadMessageHistoryItem,
  type SmartleadLeadRow,
} from "@/lib/smartlead";
import { syncPipelineForCategory } from "@/lib/pipeline-leads";
import { isSurrogateId } from "@/lib/provider-inbox";

const CATEGORY_REFRESH_TTL_MS = 30_000;
let cachedCategories: { fetchedAt: number; map: Map<number, string> } | null = null;

async function getCategoryMap(): Promise<Map<number, string>> {
  if (cachedCategories && Date.now() - cachedCategories.fetchedAt < 5 * 60_000) {
    return cachedCategories.map;
  }
  const cats = await fetchLeadCategories().catch(() => []);
  const map = new Map<number, string>();
  for (const c of cats) {
    if (c.id !== undefined && c.name) map.set(Number(c.id), c.name);
  }
  cachedCategories = { fetchedAt: Date.now(), map };
  return map;
}

const threadRefreshInFlight = new Map<string, Promise<{ changed: boolean; category: string }>>();

/**
 * Threads this file has no business touching.
 *
 * Every read in here goes to Smartlead, and a thread key carries no platform. A reply
 * that arrived from Instantly's webhook would therefore be "refreshed" against Smartlead
 * using ids Smartlead has never issued — answered with an empty history, which is the
 * signal this module uses to blank a thread. The reply would be erased by the sync meant
 * to keep it current. Nothing here runs for a thread another platform owns.
 */
async function isForeignThread(leadId: number, campaignId: number): Promise<boolean> {
  if (!isSurrogateId(leadId) && !isSurrogateId(campaignId)) return false;
  await connectDB();
  const t = await InboxThread.findOne({ threadKey: `${leadId}:${campaignId}` })
    .select("provider").lean<{ provider?: string } | null>();
  const p = String(t?.provider || "").trim();
  return !!p && p !== "smartlead";
}

// Pull the current category for a single (lead, campaign) pair from Smartlead
// and update the InboxThread doc. Concurrent callers for the same thread share
// one in-flight Smartlead call via threadRefreshInFlight.
export async function refreshThreadCategory(
  leadId: number,
  campaignId: number,
  opts?: { force?: boolean },
): Promise<{ changed: boolean; category: string }> {
  const dedupKey = `${leadId}:${campaignId}:${opts?.force ? "force" : "soft"}`;
  const existing = threadRefreshInFlight.get(dedupKey);
  if (existing) return existing;
  const p = doRefreshThreadCategory(leadId, campaignId, opts).finally(() => {
    threadRefreshInFlight.delete(dedupKey);
  });
  threadRefreshInFlight.set(dedupKey, p);
  return p;
}

async function doRefreshThreadCategory(
  leadId: number,
  campaignId: number,
  opts?: { force?: boolean },
): Promise<{ changed: boolean; category: string }> {
  await connectDB();
  if (await isForeignThread(leadId, campaignId)) return { changed: false, category: "" };
  const threadKey = `${leadId}:${campaignId}`;
  const existing = await InboxThread.findOne({ threadKey })
    .select("category categorySyncedAt")
    .lean<{ category?: string; categorySyncedAt?: Date | null }>();

  if (existing && !opts?.force && existing.categorySyncedAt
      && Date.now() - new Date(existing.categorySyncedAt).getTime() < CATEGORY_REFRESH_TTL_MS) {
    return { changed: false, category: existing.category || "" };
  }

  const row = await fetchLeadInCampaign(String(campaignId), String(leadId), { force: !!opts?.force });
  if (!row) {
    console.warn(`[refreshThreadCategory] no row from Smartlead for ${threadKey}`);
    if (existing) await InboxThread.updateOne({ threadKey }, { $set: { categorySyncedAt: new Date() } });
    return { changed: false, category: existing?.category || "" };
  }
  const map = asAny(row.campaign_lead_map);
  const r = asAny(row);
  const catId = (map.lead_category_id ?? r.lead_category_id ?? null) as number | null;
  const leadStatus = String(map.status || r.status || "").toUpperCase();

  let newCategory = "";
  if (catId != null) {
    const cats = await getCategoryMap();
    newCategory = cats.get(Number(catId)) || "";
  }

  const changed = newCategory !== (existing?.category || "");
  console.log(`[refreshThreadCategory] ${threadKey}: catId=${catId} name="${newCategory}" prev="${existing?.category || ""}" changed=${changed} threadExists=${!!existing}`);
  if (existing) {
    await InboxThread.updateOne(
      { threadKey },
      { $set: { category: newCategory, leadStatus, categorySyncedAt: new Date() } },
    );
  }

  {
    const lead = asAny(row.lead);
    const sync = await syncPipelineForCategory({
      leadId,
      campaignId,
      category: newCategory,
      source: "refresh",
      lead: {
        first_name: String(lead.first_name || ""),
        last_name: String(lead.last_name || ""),
        email: String(lead.email || "").trim(),
        company_name: String(lead.company_name || ""),
        job_title: String(lead.job_title || ""),
        phone_number: String(lead.phone_number || ""),
      },
    }).catch((e) => {
      console.warn(`[refreshThreadCategory] pipeline sync failed ${threadKey}:`, e instanceof Error ? e.message : e);
      return { action: "noop" as const };
    });
    console.log(`[refreshThreadCategory] pipeline ${threadKey} category="${newCategory}" action=${sync.action}`);
  }

  return { changed, category: newCategory };
}

// Webhooks are the primary source of fresh data; the full poll-sync is only a
// backstop in case a webhook is missed. So allow data to age 6h before the
// next idle GET kicks one off.
export const INBOX_STALE_MS = 6 * 60 * 60_000;
const HEARTBEAT_TIMEOUT_MS = 2 * 60_000;
const HEARTBEAT_INTERVAL_MS = 20_000;
const LEADS_PAGE_SIZE = 100;
// Cap on lead pages scanned per campaign. The loop already breaks early once a page
// returns < LEADS_PAGE_SIZE, so this only bites on very large ("bulk") campaigns.
// It was 50 (5,000 leads) — a 5,352-lead bulk campaign left ~350 leads unscanned, so
// their replies were never ingested. Raise to cover realistic bulk sizes.
const MAX_LEAD_PAGES_PER_CAMPAIGN = Number(process.env.INBOX_SYNC_MAX_LEAD_PAGES) || 300;
const PER_CAMPAIGN_HISTORY_CONCURRENCY = 3;

const ENGAGED_STATUSES = new Set([
  "REPLIED",
  "INTERESTED",
  "NOT_INTERESTED",
  "MEETING_BOOKED",
  "MEETING_COMPLETED",
  "OUT_OF_OFFICE",
  "WRONG_PERSON",
  "DO_NOT_CONTACT",
]);

function asAny(v: unknown): Record<string, unknown> {
  return (v as Record<string, unknown>) || {};
}

function isEngaged(row: SmartleadLeadRow): boolean {
  const m = asAny(row.campaign_lead_map);
  const r = asAny(row);
  const status = String(m.status || r.status || "").toUpperCase();
  if (status && ENGAGED_STATUSES.has(status)) return true;
  if (m.is_replied === true || r.is_replied === true) return true;
  if (m.replied === true || r.replied === true) return true;
  if (m.has_replied === true || r.has_replied === true) return true;
  if (m.lead_category_id != null) return true;
  if (r.lead_category_id != null) return true;
  if (m.last_replied_at || r.last_replied_at) return true;
  if (m.last_reply_received_at || r.last_reply_received_at) return true;
  if (m.reply_received_at || r.reply_received_at) return true;
  const replyCount = Number(m.total_replied_count ?? r.total_replied_count ?? 0);
  if (Number.isFinite(replyCount) && replyCount > 0) return true;
  return false;
}

function makeThreadKey(leadId: number, campaignId: number) {
  return `${leadId}:${campaignId}`;
}

function parseDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function previewFromHtml(html: string, max = 240): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function isReplyType(type: string | undefined): boolean {
  if (!type) return false;
  const t = type.toString().toUpperCase();
  return t === "REPLY" || t === "RECEIVED" || t === "INBOUND" || t.includes("REPLY");
}

// Derive a person name from an email local part (e.g. shobhit.kumar@ -> "Shobhit Kumar").
function humanizeLocalPart(email: string): { first: string; last: string } {
  const local = (email || "").split("@")[0] || "";
  const parts = local.split(/[._\-+]+/).filter((p) => p && /[a-zA-Z]/.test(p) && !/^\d+$/.test(p));
  const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : "");
  const [f = "", ...r] = parts.map(cap);
  return { first: f, last: r.join(" ") };
}

// Pull the sender's name from an email's sign-off (e.g. "Regards,\nShobhit Sharma").
// Smartlead's message API strips the From display name, so the signature is the only
// place the real name (e.g. a colleague replying for the lead) survives.
// A reply quotes the mail it answers, so OUR original sign-off ("Regards, Prachi Dev")
// sits inside the replier's body. Cut everything from the first quote marker before
// looking for a signature — otherwise we read our own name as the replier's, which is
// exactly how threads ended up labelled with the sending mailbox's owner.
function stripQuotedReply(text: string): string {
  const markers = [
    /^\s*On\s.{0,160}?\bwrote:\s*$/im,
    /^\s*-{2,}\s*Original Message\s*-{2,}/im,
    /^\s*-{2,}\s*Forwarded message\s*-{2,}/im,
    /^\s*_{5,}\s*$/m,
    /^\s*From:\s+.+$/im,
    /^\s*>+\s?/m,
  ];
  let cut = text.length;
  for (const re of markers) {
    const m = re.exec(text);
    if (m && m.index >= 0 && m.index < cut) cut = m.index;
  }
  return text.slice(0, cut);
}

function nameFromSignature(bodyHtml: string, rejectFirst?: Set<string>): { first: string; last: string } {
  const raw = (bodyHtml || "")
    .replace(/<\/(p|div|br|tr)>/gi, "\n").replace(/<br\s*\/?>(?=)/gi, "\n")
    .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  const text = stripQuotedReply(raw);
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const signoff = /^(regards|thanks|thank you|thanks & regards|best|best regards|warm regards|kind regards|sincerely|cheers|warmly|br)[\s,!.]*$/i;
  const looksLikeName = (c: string) => /^[A-Za-z][A-Za-z.'-]*(\s+[A-Za-z][A-Za-z.'-]*){0,3}$/.test(c) && c.length <= 40 && !c.includes("@");
  for (let i = 0; i < lines.length; i++) {
    if (signoff.test(lines[i])) {
      for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
        if (looksLikeName(lines[j])) {
          const [f = "", ...r] = lines[j].split(/\s+/);
          // Backstop: never return one of our own sender names even if the quote strip
          // missed a client's quoting style.
          if (rejectFirst && rejectFirst.has(f.toLowerCase())) return { first: "", last: "" };
          return { first: f, last: r.join(" ") };
        }
      }
    }
  }
  return { first: "", last: "" };
}

function statusOf(row: SmartleadLeadRow): string {
  return ((row.campaign_lead_map?.status as string) || "").toUpperCase();
}

export async function getSyncState() {
  await connectDB();
  let state = await InboxSyncState.findOne({ key: "global" });
  if (!state) state = await InboxSyncState.create({ key: "global" });
  return state;
}

export function isStale(lastSyncedAt: Date | null | undefined) {
  if (!lastSyncedAt) return true;
  return Date.now() - new Date(lastSyncedAt).getTime() > INBOX_STALE_MS;
}

async function tryAcquireSyncLock(): Promise<boolean> {
  await connectDB();
  const heartbeatCutoff = new Date(Date.now() - HEARTBEAT_TIMEOUT_MS);
  const now = new Date();
  const res = await InboxSyncState.updateOne(
    {
      key: "global",
      $or: [
        { syncingAt: null },
        { heartbeatAt: null },
        { heartbeatAt: { $lt: heartbeatCutoff } },
      ],
    },
    {
      $set: {
        syncingAt: now,
        heartbeatAt: now,
        cancelRequested: false,
        progress: { stage: "starting", campaignsTotal: 0, campaignsProcessed: 0, currentCampaign: "", leadsScanned: 0, threadsPersisted: 0 },
        lastError: "",
      },
    },
    { upsert: true },
  );
  return (res.upsertedCount || 0) > 0 || (res.modifiedCount || 0) > 0;
}

async function releaseSyncLock(error?: string) {
  await connectDB();
  await InboxSyncState.updateOne(
    { key: "global" },
    { $set: { syncingAt: null, heartbeatAt: null, cancelRequested: false, lastError: error || "" } },
  );
}

async function isCancelled(): Promise<boolean> {
  await connectDB();
  const doc = await InboxSyncState.findOne({ key: "global" }).select("cancelRequested").lean<{ cancelRequested?: boolean }>();
  return !!doc?.cancelRequested;
}

export async function requestSyncCancel(): Promise<void> {
  await connectDB();
  await InboxSyncState.updateOne(
    { key: "global" },
    { $set: { cancelRequested: true } },
  );
}

async function heartbeat(progress?: Record<string, unknown>) {
  await connectDB();
  const set: Record<string, unknown> = { heartbeatAt: new Date() };
  if (progress) {
    for (const [k, v] of Object.entries(progress)) set[`progress.${k}`] = v;
  }
  await InboxSyncState.updateOne({ key: "global" }, { $set: set });
}

async function persistThreadFromMessages(args: {
  leadId: number;
  campaignId: number;
  campaignName: string;
  campaignStatus: string;
  lead: NonNullable<SmartleadLeadRow["lead"]>;
  leadStatus: string;
  category: string;
  messages: SmartleadMessageHistoryItem[];
}): Promise<boolean> {
  const { leadId, campaignId, campaignName, campaignStatus, lead, leadStatus, category, messages } = args;
  const threadKey = makeThreadKey(leadId, campaignId);
  const replyMessages = messages.filter((m) => isReplyType(m.type));
  if (replyMessages.length === 0) return false;

  await connectDB();

  const msgOps = messages.map((m, idx) => {
    const messageId = m.message_id || m.stats_id || `${leadId}-${campaignId}-${idx}`;
    const time = parseDate(m.time);
    return InboxMessage.updateOne(
      { messageId },
      {
        $set: {
          messageId,
          threadKey,
          leadId,
          campaignId,
          time,
          type: m.type || "",
          subject: m.subject || "",
          body: m.email_body || "",
          fromEmail: m.from || "",
          toEmail: m.to || "",
          openCount: m.open_count || 0,
          clickCount: m.click_count || 0,
          syncedAt: new Date(),
        },
      },
      { upsert: true },
    );
  });
  await Promise.all(msgOps);

  const lastReply = replyMessages[replyMessages.length - 1];
  const lastReplyAt = parseDate(lastReply?.time) || new Date();

  // Reflect the ACTUAL replier (may be a colleague of the lead — different email on the
  // same account), with a name derived from the From display name / sign-off / local
  // part. Never a sending mailbox, and fall back to the lead record when needed.
  const sentFroms = new Set(
    messages.filter((m) => !isReplyType(m.type)).map((m) => (parseFromAddress(m.from || "").email || "").toLowerCase()).filter(Boolean),
  );
  const replyFrom = parseFromAddress(replyMessages[0]?.from || lastReply?.from);
  const counterpartyEmail = (replyFrom.email || "").toLowerCase();
  const isExternalReplier = !!counterpartyEmail && !sentFroms.has(counterpartyEmail);
  const ourFirstNames = new Set(
    [...sentFroms].map((a) => humanizeLocalPart(a).first.toLowerCase()).filter(Boolean),
  );
  const sig = nameFromSignature(replyMessages[0]?.email_body || lastReply?.email_body || "", ourFirstNames);
  const localName = humanizeLocalPart(counterpartyEmail);
  const displayEmail = isExternalReplier ? counterpartyEmail : (lead.email || lastReply?.from || "");
  const displayFirst = (isExternalReplier ? (replyFrom.first || sig.first || localName.first) : "") || lead.first_name || "";
  const displayLast = (isExternalReplier ? (replyFrom.last || sig.last || localName.last) : "") || lead.last_name || "";

  await InboxThread.updateOne(
    { threadKey },
    {
      $set: {
        threadKey,
        leadId,
        campaignId,
        campaignName,
        campaignStatus,
        leadFirstName: displayFirst,
        leadLastName: displayLast,
        leadEmail: displayEmail,
        leadCompany: lead.company_name || "",
        leadTitle: lead.job_title || "",
        leadPhone: lead.phone_number || "",
        leadStatus,
        category,
        replyCount: replyMessages.length,
        lastReplyAt,
        lastReplyPreview: previewFromHtml(lastReply?.email_body || ""),
        lastReplySubject: lastReply?.subject || "",
        syncedAt: new Date(),
        messageHistorySyncedAt: new Date(),
      },
    },
    { upsert: true },
  );

  await syncPipelineForCategory({
    leadId,
    campaignId,
    category,
    source: "refresh",
    lead: {
      first_name: lead.first_name,
      last_name: lead.last_name,
      email: (lead.email || lastReply?.from || "").trim(),
      company_name: lead.company_name,
      job_title: lead.job_title,
      phone_number: lead.phone_number,
    },
  }).catch((e) => console.warn(`[persistThreadFromMessages] pipeline sync failed ${threadKey}:`, e instanceof Error ? e.message : e));
  return true;
}

async function mapLimitedLocal<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      try { results[idx] = await fn(items[idx]); }
      catch { results[idx] = undefined as unknown as R; }
    }
  });
  await Promise.all(workers);
  return results;
}

const CAMPAIGN_PARALLELISM = 4;

export async function syncMasterInbox(opts?: { refreshExisting?: boolean }): Promise<{ campaigns: number; threads: number; refreshed?: number; skipped?: boolean; cancelled?: boolean; error?: string }> {
  const acquired = await tryAcquireSyncLock();
  if (!acquired) return { campaigns: 0, threads: 0, skipped: true };

  let totalThreads = 0;
  let processedCampaigns = 0;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  try {
    heartbeatTimer = setInterval(() => { void heartbeat(); }, HEARTBEAT_INTERVAL_MS);

    let refreshed = 0;
    if (opts?.refreshExisting && !(await isCancelled())) {
      const windowDays = Number(process.env.INBOX_SYNC_REFRESH_WINDOW_DAYS) || 30;
      const maxRefresh = Number(process.env.INBOX_SYNC_REFRESH_MAX) || 400;
      const freshMs = Number(process.env.INBOX_SYNC_FRESH_MS) || 600_000;
      const refreshCutoff = new Date(Date.now() - windowDays * 86_400_000);
      const freshThreshold = new Date(Date.now() - freshMs);
      await connectDB();
      const toRefresh = await InboxThread.find({
        lastReplyAt: { $gte: refreshCutoff },
        $or: [
          { messageHistorySyncedAt: { $exists: false } },
          { messageHistorySyncedAt: null },
          { messageHistorySyncedAt: { $lt: freshThreshold } },
        ],
      })
        .sort({ messageHistorySyncedAt: 1 })
        .limit(maxRefresh)
        .select("leadId campaignId")
        .lean<{ leadId: number; campaignId: number }[]>();
      await heartbeat({ stage: "refreshing", refreshTotal: toRefresh.length, refreshDone: 0 });
      let rcursor = 0;
      const refreshWorkers = Array.from({ length: Math.min(4, toRefresh.length) }, async () => {
        while (rcursor < toRefresh.length) {
          if (await isCancelled()) return;
          const item = toRefresh[rcursor++];
          if (!item) continue;
          const { leadId, campaignId } = item;
          if (!Number.isFinite(leadId) || !Number.isFinite(campaignId)) continue;
          try {
            await syncThreadMessages(Number(leadId), Number(campaignId), { force: true });
          } catch {
            continue;
          }
          refreshed++;
          if (refreshed % 3 === 0) await heartbeat({ stage: "refreshing", refreshTotal: toRefresh.length, refreshDone: refreshed });
        }
      });
      await Promise.all(refreshWorkers);
      await heartbeat({ stage: "refreshing", refreshTotal: toRefresh.length, refreshDone: refreshed });
    }

    const [campaigns, categories] = await Promise.all([
      fetchAllCampaigns(),
      fetchLeadCategories().catch(() => []),
    ]);
    const categoryById = new Map<number, string>();
    for (const c of categories) {
      if (c.id !== undefined && c.name) categoryById.set(Number(c.id), c.name);
    }

    const active = campaigns.filter((c) => c.id !== undefined && (c.status || "").toLowerCase() !== "drafted");
    await heartbeat({ stage: "scanning", campaignsTotal: active.length, campaignsProcessed: 0 });

    // Pre-load every threadKey we already have. Skipping these in the engaged
    // loop eliminates the bulk of message-history calls (which is what
    // dominates the sync time).
    await connectDB();
    const existingDocs = await InboxThread.find({}).select("threadKey").lean<{ threadKey: string }[]>();
    const existingKeys = new Set(existingDocs.map((d) => d.threadKey));
    console.log(`[inbox-sync] existing threads in DB: ${existingKeys.size}`);

    async function processCampaign(campaign: { id?: number | string; name?: string; status?: string }) {
      if (campaign.id === undefined) return;
      if (await isCancelled()) return;
      const campaignId = Number(campaign.id);
      const campaignName = campaign.name || `Campaign ${campaignId}`;
      const campaignStatus = campaign.status || "";

      // Page through leads, collect engaged + new.
      const engagedNew: SmartleadLeadRow[] = [];
      let totalLeadsThisCampaign = 0;
      for (let page = 0; page < MAX_LEAD_PAGES_PER_CAMPAIGN; page++) {
        if (await isCancelled()) return;
        let resp;
        try {
          resp = await fetchCampaignLeads(String(campaignId), { limit: LEADS_PAGE_SIZE, offset: page * LEADS_PAGE_SIZE });
        } catch (e) {
          console.warn(`[inbox-sync] leads fetch failed for campaign ${campaignId} page ${page}:`, e);
          break;
        }
        const rows = resp.data || [];
        if (rows.length === 0) break;
        totalLeadsThisCampaign += rows.length;
        for (const row of rows) {
          if (!isEngaged(row)) continue;
          const leadId = Number(row.lead?.id);
          if (!Number.isFinite(leadId)) continue;
          if (existingKeys.has(makeThreadKey(leadId, campaignId))) continue; // already have it
          engagedNew.push(row);
        }
        if (rows.length < LEADS_PAGE_SIZE) break;
      }

      console.log(`[inbox-sync] campaign ${campaignId} "${campaignName}": ${totalLeadsThisCampaign} leads, ${engagedNew.length} new engaged`);

      if (engagedNew.length === 0) return;

      await mapLimitedLocal(engagedNew, PER_CAMPAIGN_HISTORY_CONCURRENCY, async (row) => {
        if (await isCancelled()) return;
        const lead = row.lead;
        if (!lead?.id) return;
        const leadId = Number(lead.id);
        const leadStatus = statusOf(row);
        const catId = row.campaign_lead_map?.lead_category_id ?? row.lead_category_id ?? null;
        const category = catId !== null && catId !== undefined ? (categoryById.get(Number(catId)) || "") : "";
        try {
          const messages = await fetchLeadMessageHistory(String(campaignId), String(leadId));
          const persisted = await persistThreadFromMessages({
            leadId,
            campaignId,
            campaignName,
            campaignStatus,
            lead,
            leadStatus,
            category,
            messages,
          });
          if (persisted) {
            totalThreads++;
            existingKeys.add(makeThreadKey(leadId, campaignId));
            await heartbeat({ threadsPersisted: totalThreads });
          }
        } catch {
          // Skip this lead; sync continues.
        }
      });
    }

    // Process campaigns in parallel — bounded by CAMPAIGN_PARALLELISM. Each
    // worker also respects the global rate budget + 6-concurrency request cap.
    let cursor = 0;
    const workers = Array.from({ length: Math.min(CAMPAIGN_PARALLELISM, active.length) }, async () => {
      while (cursor < active.length) {
        const idx = cursor++;
        const campaign = active[idx];
        try {
          await heartbeat({ currentCampaign: campaign.name || `Campaign ${campaign.id}` });
          await processCampaign(campaign);
        } catch (e) {
          console.warn(`[inbox-sync] campaign worker error:`, e);
        }
        processedCampaigns++;
        await heartbeat({ campaignsProcessed: processedCampaigns });
      }
    });
    await Promise.all(workers);

    await connectDB();
    await InboxSyncState.updateOne(
      { key: "global" },
      {
        $set: {
          lastSyncedAt: new Date(),
          lastSyncedCampaignCount: active.length,
          lastSyncedThreadCount: totalThreads,
          lastSyncNewThreads: totalThreads,
          lastSyncRefreshed: refreshed,
          lastSyncCompletedAt: new Date(),
          lastError: "",
        },
      },
    );
    await releaseSyncLock();
    return { campaigns: active.length, threads: totalThreads, refreshed };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Sync failed";
    await releaseSyncLock(msg);
    return { campaigns: 0, threads: totalThreads, error: msg };
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  }
}

function parseFromAddress(raw: string | undefined): { email: string; first: string; last: string } {
  const s = (raw || "").trim();
  if (!s) return { email: "", first: "", last: "" };
  const m = s.match(/^(?:"?([^"<]+?)"?\s*)?<([^>]+)>$/);
  let email = s;
  let name = "";
  if (m) { name = (m[1] || "").trim(); email = m[2].trim(); }
  else if (s.includes("@")) email = s;
  const [first = "", ...rest] = name.split(/\s+/);
  return { email, first, last: rest.join(" ") };
}

export async function syncThreadMessages(leadId: number, campaignId: number, opts?: { force?: boolean }): Promise<{ messages: number; error?: string }> {
  try {
    if (await isForeignThread(leadId, campaignId)) return { messages: 0 };
    const threadKey = makeThreadKey(leadId, campaignId);
    if (opts?.force) {
      // Bust both L1 (memory) and L2 (Mongo) caches for this thread's history
      // so the upcoming fetch hits Smartlead live and sees the new reply.
      await invalidateSmartleadCache(`/campaigns/${campaignId}/leads/${leadId}/message-history`).catch(() => {});
    }
    const history = await fetchLeadMessageHistory(String(campaignId), String(leadId), { force: !!opts?.force });
    if (history.length === 0) {
      await connectDB();
      await InboxThread.updateOne(
        { threadKey },
        { $set: { messageHistorySyncedAt: new Date() } },
      );
      return { messages: 0 };
    }

    await connectDB();
    const ops = history.map((m: SmartleadMessageHistoryItem, idx) => {
      const messageId = m.message_id || m.stats_id || `${leadId}-${campaignId}-${idx}`;
      const time = parseDate(m.time);
      return InboxMessage.updateOne(
        { messageId },
        {
          $set: {
            messageId,
            threadKey,
            leadId,
            campaignId,
            time,
            type: m.type || "",
            subject: m.subject || "",
            body: m.email_body || "",
            fromEmail: m.from || "",
            toEmail: m.to || "",
            openCount: m.open_count || 0,
            clickCount: m.click_count || 0,
            syncedAt: new Date(),
          },
        },
        { upsert: true },
      );
    });
    await Promise.all(ops);

    const replyMessages = history.filter((m) => isReplyType(m.type));
    const last = replyMessages[replyMessages.length - 1] || history[history.length - 1];

    // Enrich whenever the thread is missing lead/campaign info — not only on
    // first creation. The webhook handler upserts the thread with just the
    // body + email, so by the time we get here the doc usually exists but
    // has no leadFirstName / campaignName, which would render as "Unknown".
    const existing = await InboxThread.findOne({ threadKey }).lean<{
      leadEmail?: string;
      leadFirstName?: string;
      leadLastName?: string;
      campaignName?: string;
    }>();
    const setFields: Record<string, unknown> = {
      threadKey,
      leadId,
      campaignId,
      messageHistorySyncedAt: new Date(),
      lastReplyPreview: previewFromHtml(last?.email_body || ""),
      lastReplySubject: last?.subject || "",
      replyCount: replyMessages.length || 1,
      lastReplyAt: parseDate(last?.time) || new Date(),
      syncedAt: new Date(),
    };

    // The lead is the conversation COUNTERPARTY — never the campaign's own sending
    // mailbox. Threads were sometimes labelled with the sender's address (e.g.
    // deep@novahqops.com) instead of the actual replier (amit.gupta@…), which hid the
    // reply under the wrong identity. Derive the lead's address from the messages: the
    // replier's from-address (unambiguous), excluding any address we sent FROM.
    const sentFroms = new Set(
      history.filter((m) => !isReplyType(m.type)).map((m) => (parseFromAddress(m.from || "").email || "").toLowerCase()).filter(Boolean),
    );
    const replyFrom = parseFromAddress(replyMessages[0]?.from || last?.from);
    const counterpartyEmail = (replyFrom.email || "").toLowerCase();
    const existingIsSenderMailbox = !!existing?.leadEmail && sentFroms.has(existing.leadEmail.toLowerCase());

    // The person who actually replied is the counterparty — which can be a COLLEAGUE
    // of the original lead (e.g. lead siddhanth@…, but shobhit@… replies). Reflect the
    // real replier so the thread shows who engaged, matching the sending platform.
    // Derive their name from: From display name → the reply's sign-off signature →
    // the email local part — since the message API strips the From display name.
    const ourFirstNames = new Set(
      [...sentFroms].map((a) => humanizeLocalPart(a).first.toLowerCase()).filter(Boolean),
    );
    const sig = nameFromSignature(replyMessages[0]?.email_body || last?.email_body || "", ourFirstNames);
    const localName = humanizeLocalPart(counterpartyEmail);
    const replierFirst = replyFrom.first || sig.first || localName.first;
    const replierLast = replyFrom.last || sig.last || localName.last;

    if (counterpartyEmail && !sentFroms.has(counterpartyEmail)) {
      // A real external replier — always label the thread with them + a non-blank name.
      setFields.leadEmail = counterpartyEmail;
      if (replierFirst) setFields.leadFirstName = replierFirst;
      if (replierLast) setFields.leadLastName = replierLast;
    }

    // Everyone on the thread who is not us.
    //
    // This used to be the senders of replies only, which lost two kinds of person: the
    // lead we originally wrote to, once a colleague replied from a different address and
    // took over the thread's identity — we mailed chandu.potti@, ckp@ answered, and
    // chandu.potti@ vanished from the portal while the sending platform still showed both
    // — and anyone else addressed on a reply.
    //
    // So every address on every message is taken, from and to alike, minus our own
    // mailboxes. It feeds the search index and the "also on this thread" line, so a thread
    // can be found by whoever is on it rather than only by whoever spoke last.
    const everyone = new Map<string, string>();
    const noteAddress = (raw: string) => {
      // A To/Cc header can carry several addresses; the platform sends them as one string.
      for (const piece of String(raw || "").split(/[,;]/)) {
        const p = parseFromAddress(piece);
        const email = (p.email || "").toLowerCase();
        if (!email || sentFroms.has(email)) continue;
        // Never a system address. The Inbox decides what is an untracked reply by matching
        // this very field, so filing a mailer-daemon here would push an ordinary thread out
        // of the Inbox and into Untracked — a worse bug than the one being fixed.
        if (isUntrackedSender(email)) continue;
        const name = [p.first, p.last].filter(Boolean).join(" ");
        // Keep the best name seen for an address rather than the last.
        if (!everyone.has(email) || (name && !everyone.get(email))) everyone.set(email, name);
      }
    };
    for (const m of history) {
      noteAddress(m.from || "");
      noteAddress((m as { to?: string }).to || "");
      noteAddress((m as { cc?: string }).cc || "");
    }
    const participants = Array.from(new Set(
      Array.from(everyone.entries()).flatMap(([email, name]) => [email, name].filter(Boolean)),
    )).join(" ");
    if (participants) setFields.replyParticipants = participants;

    const needsLeadInfo = !existing || (!existing.leadFirstName && !existing.leadLastName) || existingIsSenderMailbox;
    const needsCampaignInfo = !existing || !existing.campaignName;

    if (needsLeadInfo || needsCampaignInfo) {
      const leadFromAddr = replyFrom;
      const [campaignMeta, leadRow] = await Promise.all([
        needsCampaignInfo ? fetchCampaign(String(campaignId)).catch(() => null) : Promise.resolve(null),
        needsLeadInfo ? fetchLeadInCampaign(String(campaignId), String(leadId)).catch(() => null) : Promise.resolve(null),
      ]);
      const leadMeta = leadRow?.lead || (await fetchLead(String(leadId)).catch(() => null));
      if (needsCampaignInfo) {
        setFields.campaignName = campaignMeta?.name || `Campaign ${campaignId}`;
        setFields.campaignStatus = campaignMeta?.status || "";
      }
      if (needsLeadInfo) {
        // Prefer the counterparty (from the actual reply); only fall back to Smartlead's
        // lead record / existing value, and never overwrite with a sending mailbox.
        const metaEmail = (leadMeta?.email || "").toLowerCase();
        const safeMeta = metaEmail && !sentFroms.has(metaEmail) ? metaEmail : "";
        // `leadFromAddr` is the first reply's From — but with no replies yet it falls back
        // to the last message in the history, which is one of OUR sent mails. Using its
        // display name labelled the thread (and the pipeline row it creates) with the
        // sending mailbox's owner instead of the lead. Drop it when it is ours, and
        // humanize the lead's own address instead.
        const fromIsOurs = !!leadFromAddr.email && sentFroms.has(leadFromAddr.email.toLowerCase());
        const safeFrom = fromIsOurs ? { first: "", last: "", email: "" } : leadFromAddr;
        setFields.leadEmail = counterpartyEmail && !sentFroms.has(counterpartyEmail) ? counterpartyEmail : (safeMeta || safeFrom.email || existing?.leadEmail || "");
        const fromAddress = humanizeLocalPart(String(setFields.leadEmail || ""));
        setFields.leadFirstName = (setFields.leadFirstName as string) || leadMeta?.first_name || safeFrom.first || fromAddress.first || "";
        setFields.leadLastName = (setFields.leadLastName as string) || leadMeta?.last_name || safeFrom.last || fromAddress.last || "";
        if (leadMeta?.company_name) setFields.leadCompany = leadMeta.company_name;
        if (leadMeta?.job_title) setFields.leadTitle = leadMeta.job_title;
        if (leadMeta?.phone_number) setFields.leadPhone = leadMeta.phone_number;
      }
    }
    await InboxThread.updateOne({ threadKey }, { $set: setFields }, { upsert: true });

    return { messages: history.length };
  } catch (e) {
    return { messages: 0, error: e instanceof Error ? e.message : "Sync failed" };
  }
}
