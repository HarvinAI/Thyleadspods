import { connectDB } from "./mongodb";
import ClientCampaign from "./models/client-campaign";
import CampaignSnapshot from "./models/campaign-snapshot";
import { mergeCampaignAnalytics } from "./campaign-analytics-store";
import {
  fetchCampaignAnalytics,
  fetchAllCampaigns,
  fetchCampaignSequences,
  fetchCampaignEmailAccounts,
  fetchCampaignStatistics,
  fetchCampaignLeads,
  fetchCampaignSchedule,
  getCampaignReplyMetrics,
  isSmartleadRateLimited,
  smartleadUsageInWindow,
  fetchCampaignDailyAnalytics,
} from "./smartlead";
import { recordEnrolments } from "@/lib/execution/enrolment";

const LIVE_RESERVE = 110;

function domainOf(email: string): string {
  const d = (email || "").toLowerCase().trim().split("@")[1] || "";
  return d.replace(/^www\./, "");
}

type LocalLite = { id: string; smartleadCampaignId?: number | null; projectId?: string };

// Pull a campaign's Smartlead data into its snapshot. Runs on the WORKER only —
// never on a page request. Bounded so a huge campaign can't run forever.
export async function syncCampaignSnapshot(local: LocalLite, opts: { force?: boolean } = {}): Promise<boolean> {
  const force = !!opts.force;
  if (!local.smartleadCampaignId) return false;
  const cid = String(local.smartleadCampaignId);
  await connectDB();
  await CampaignSnapshot.updateOne(
    { localId: local.id },
    { $set: { smartleadCampaignId: local.smartleadCampaignId, projectId: local.projectId || "", syncingAt: new Date() } },
    { upsert: true },
  );
  try {
    const [analyticsRaw, sequencesRaw, accountsRaw, replyMetrics, scheduleRaw, allCampaigns] = await Promise.all([
      fetchCampaignAnalytics(cid).catch(() => null),
      fetchCampaignSequences(cid).catch(() => []),
      fetchCampaignEmailAccounts(cid).catch(() => []),
      getCampaignReplyMetrics(cid).catch(() => ({ uniqueReplyCount: 0, positiveReplyCount: 0 })),
      fetchCampaignSchedule(cid).catch(() => null),
      fetchAllCampaigns().catch(() => []),
    ]);

    // The campaign card reads its stats from the campaigns-LIST endpoint, while the
    // per-campaign ANALYTICS endpoint can report different sent/reply counts for the
    // same campaign. Prefer the LIST numbers for the headline counts so the Campaign
    // Details view matches the card exactly (fixes the 21% card / 19% detail mismatch).
    const listRow = ((allCampaigns || []).find((c) => Number(c.id) === Number(cid)) as unknown) as (Record<string, unknown> | undefined);
    const n = (v: unknown): number | undefined => (v != null && Number.isFinite(Number(v)) ? Number(v) : undefined);
    const analytics: Record<string, unknown> | null = analyticsRaw ? { ...analyticsRaw } : (listRow ? {} : null);
    if (analytics && listRow) {
      for (const k of ["sent_count", "total_count", "open_count", "unique_open_count", "reply_count", "unique_reply_count", "positive_reply_count", "bounce_count", "unsubscribed_count", "click_count", "unique_click_count"] as const) {
        const lv = n(listRow[k]);
        if (lv !== undefined) analytics[k] = lv;
      }
    }
    // Keep the separately-stored reply metrics aligned with the same LIST source.
    const listUniqueReplies = n(listRow?.unique_reply_count) ?? n(listRow?.reply_count);
    const listPositive = n(listRow?.positive_reply_count);
    const uniqueReplyCount = listUniqueReplies ?? replyMetrics.uniqueReplyCount;
    const positiveReplyCount = listPositive ?? replyMetrics.positiveReplyCount;

    const sequences = (sequencesRaw || [])
      .map((s) => {
        // Smartlead's GET returns the content under `sequence_variants` (the
        // top-level subject/email_body are empty when variants are used). Read
        // that first so multi-variant sequences aren't dropped as empty.
        const variant = (Array.isArray(s.sequence_variants) && s.sequence_variants[0])
          || (Array.isArray((s as { seq_variants?: Array<{ subject?: string; email_body?: string }> }).seq_variants) ? (s as { seq_variants?: Array<{ subject?: string; email_body?: string }> }).seq_variants![0] : undefined)
          || undefined;
        return {
          step: s.seq_number || 0,
          delayDays: s.seq_delay_details?.delay_in_days ?? s.seq_delay_details?.delayInDays ?? 0,
          subject: s.subject || variant?.subject || "",
          body: s.email_body || variant?.email_body || "",
        };
      })
      // Keep every real Smartlead step (has a seq_number), even if its subject/body
      // is still empty — a follow-up step is a real step. This keeps the sequence
      // count consistent with Smartlead (and the Settings/Edit views).
      .filter((s) => s.step > 0 || s.subject || s.body)
      .sort((a, b) => a.step - b.step);

    const emailAccounts = (accountsRaw || []).map((a) => ({
      fromName: a.from_name || "",
      fromEmail: a.from_email || a.username || "",
      dailyLimit: a.message_per_day || 0,
      dailySent: a.warmup_details?.daily_sent_count ?? a.daily_sent_count ?? 0,
      smtpOk: a.is_smtp_success !== false,
      imapOk: a.is_imap_success !== false,
      warmupStatus: a.warmup_details?.status || a.status || "",
      warmupReputation: a.warmup_details?.warmup_reputation ?? null,
      blocked: !!(a.is_blocked || a.is_banned),
    }));

    // ── sequence breakup + daily reach from /statistics (parallel batches, bounded)
    const seq = new Map<number, { step: number; sent: number; opened: number; clicked: number; replied: number; bounced: number; unsubscribed: number }>();
    const days = new Map<string, { date: string; sent: number; opened: number; clicked: number; replied: number; bounced: number }>();
    const perLead = new Map<string, { step: number; subject: string; sentAt: string; opened: boolean; replied: boolean; bounced: boolean; unsubscribed: boolean; activities: Array<{ step: number; sentAt: string; subject: string; body: string; opened: boolean; replied: boolean }> }>();
    let statsSampled = false;
    const SBATCH = 3, SMAX = 12;
    for (let base = 0; base < SMAX; base += SBATCH) {
      if (isSmartleadRateLimited() || (!force && smartleadUsageInWindow() > LIVE_RESERVE)) { statsSampled = true; break; }
      const pages = await Promise.all(Array.from({ length: SBATCH }, (_, i) => fetchCampaignStatistics(cid, { limit: 100, offset: (base + i) * 100 }).catch(() => null)));
      let anyFull = false;
      for (const resp of pages) {
        const rows = (resp?.data as Array<Record<string, unknown>> | undefined) || [];
        if (rows.length === 100) anyFull = true;
        for (const r of rows) {
          const step = Number(r.sequence_number) || 1;
          if (!seq.has(step)) seq.set(step, { step, sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0, unsubscribed: 0 });
          const s = seq.get(step)!;
          if (r.sent_time) s.sent++;
          if (r.open_time) s.opened++;
          if (r.click_time) s.clicked++;
          if (r.reply_time) s.replied++;
          if (r.is_bounced) s.bounced++;
          if (r.is_unsubscribed) s.unsubscribed++;
          const le = String(r.lead_email || "").toLowerCase();
          if (le) {
            let cur = perLead.get(le);
            if (!cur) { cur = { step: 0, subject: "", sentAt: "", opened: false, replied: false, bounced: false, unsubscribed: false, activities: [] }; perLead.set(le, cur); }
            cur.bounced = cur.bounced || !!r.is_bounced;
            cur.unsubscribed = cur.unsubscribed || !!r.is_unsubscribed;
            const opened = !!r.open_time, replied = !!r.reply_time;
            cur.activities.push({ step, sentAt: String(r.sent_time || ""), subject: String(r.email_subject || ""), body: String(r.email_message || "").slice(0, 6000), opened, replied });
            cur.opened = cur.opened || opened;
            cur.replied = cur.replied || replied;
            if (step >= cur.step) { cur.step = step; cur.subject = String(r.email_subject || cur.subject); cur.sentAt = String(r.sent_time || cur.sentAt); }
          }
          const dk = r.sent_time ? new Date(String(r.sent_time)).toISOString().slice(0, 10) : "";
          // Per-day reach: the Analytics chart plots each of these series, so capture
          // them all here rather than re-deriving from a coarser trend.
          if (dk) {
            if (!days.has(dk)) days.set(dk, { date: dk, sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0 });
            const d = days.get(dk)!;
            d.sent++;
            if (r.open_time) d.opened++;
            if (r.click_time) d.clicked++;
            if (r.reply_time) d.replied++;
            if (r.is_bounced) d.bounced++;
          }
        }
      }
      if (!anyFull) break;
      if (base + SBATCH >= SMAX) statsSampled = true;
    }
    const sequenceBreakup = Array.from(seq.values()).sort((a, b) => a.step - b.step);
    const dailyReach = Array.from(days.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

    // ── leads sample + total + status counts + coverage domains (bounded)
    const leadRows: Array<Record<string, unknown>> = [];
    let totalLeads = 0;
    const first = await fetchCampaignLeads(cid, { limit: 100, offset: 0 }).catch(() => null);
    totalLeads = first?.total_leads || 0;
    leadRows.push(...((first?.data as Array<Record<string, unknown>>) || []));
    if ((first?.data?.length || 0) === 100 && !isSmartleadRateLimited() && (force || smartleadUsageInWindow() <= LIVE_RESERVE)) {
      const more = await Promise.all([1, 2, 3, 4].map((p) => fetchCampaignLeads(cid, { limit: 100, offset: p * 100 }).catch(() => null)));
      for (const m of more) leadRows.push(...((m?.data as Array<Record<string, unknown>>) || []));
    }
    const domains = new Set<string>();
    const statusCounts: Record<string, number> = {};
    const leadSample = leadRows.map((r) => {
      const lead = (r.lead as Record<string, unknown>) || {};
      const map = (r.campaign_lead_map as Record<string, unknown>) || {};
      const email = String(lead.email || "");
      const d = domainOf(email);
      if (d) domains.add(d);
      // A blank status means the lead has not been reached yet; calling it "in_sequence"
      // manufactured progress the campaign had not actually made.
      const status = String(map.status || r.status || "");
      const key = status || "not_started";
      statusCounts[key] = (statusCounts[key] || 0) + 1;
      const pl = perLead.get(email.toLowerCase());
      const lastSeqSent = pl?.step || 0;
      const opened = pl?.opened || false;
      const title = String(lead.job_title || (lead.custom_fields as Record<string, unknown> | undefined)?.title || "");
      const activities = (pl?.activities || []).slice().sort((x, y) => (x.step - y.step) || Date.parse(x.sentAt || "") - Date.parse(y.sentAt || ""));
      const repliedFromActs = activities.filter((x) => x.replied).length;
      const repliedCount = Number(map.total_replied_count) || repliedFromActs || 0;
      return { leadId: String(lead.id || ""), email, firstName: String(lead.first_name || ""), lastName: String(lead.last_name || ""), company: String(lead.company_name || ""), title, status, lastRepliedAt: (map.last_replied_at as string) || null, repliedCount, replied: repliedCount > 0 || !!pl?.replied, domain: d, sentCount: lastSeqSent, lastSeqSent, opened, lastMessage: pl?.subject || "", activities };
    });

    // Record where each lead stands in Harvin's own store. This uses data the sync has
    // already paid for; without it the only account of per-lead progress lives inside the
    // provider, and a migration would have to restart everyone at step 1.
    if (leadSample.length) {
      await recordEnrolments({
        harvinId: local.id,
        projectId: local.projectId || "",
        provider: "smartlead",
        sequenceLength: sequences.length,
        observations: leadSample.map((l) => {
          const pl = perLead.get(String(l.email || "").toLowerCase());
          return {
            email: l.email,
            firstName: l.firstName,
            lastName: l.lastName,
            companyName: l.company,
            step: l.lastSeqSent,
            lastSentAt: pl?.sentAt || null,
            replied: l.replied,
            bounced: !!pl?.bounced,
            unsubscribed: !!pl?.unsubscribed,
            providerLeadId: l.leadId,
          };
        }),
      }).catch(() => undefined);
    }

    // Never let a transient Smartlead failure (rate limit, timeout) wipe good
    // data: if a fetch came back empty, keep whatever the snapshot already has.
    const prev = await CampaignSnapshot.findOne({ localId: local.id })
      .select("emailAccounts sequences analytics")
      .lean<{ emailAccounts?: unknown[]; sequences?: unknown[]; analytics?: unknown } | null>();
    const safeEmailAccounts = emailAccounts.length > 0
      ? emailAccounts
      : (Array.isArray(prev?.emailAccounts) && prev!.emailAccounts.length > 0 ? prev!.emailAccounts : emailAccounts);
    const safeSequences = sequences.length > 0
      ? sequences
      : (Array.isArray(prev?.sequences) && prev!.sequences.length > 0 ? prev!.sequences : sequences);
    // Merge rather than overwrite: the cards may have stored fresher counters since this
    // sync started, and a monotonic counter must never go backwards.
    const safeAnalytics = mergeCampaignAnalytics(prev?.analytics as Record<string, unknown> | null, (analytics || null) as Record<string, unknown> | null);

    await CampaignSnapshot.updateOne(
      { localId: local.id },
      { $set: {
        analytics: safeAnalytics, sequences: safeSequences, emailAccounts: safeEmailAccounts, schedule: scheduleRaw, sequenceBreakup, dailyReach,
        leadSample: leadSample.slice(0, 500), totalLeads: totalLeads || leadSample.length,
        leadStatusCounts: statusCounts, coverageDomains: Array.from(domains),
        uniqueReplies: uniqueReplyCount, positiveReplies: positiveReplyCount,
        statsSampled, syncedAt: new Date(), syncingAt: null, requestedAt: null, lastError: "",
      } },
    );
    return true;
  } catch (e) {
    await CampaignSnapshot.updateOne({ localId: local.id }, { $set: { syncingAt: null, lastError: e instanceof Error ? e.message : "sync failed" } }).catch(() => undefined);
    return false;
  }
}

const FULL_RESYNC_MS = 20 * 60_000;
const TICK_MS = 30_000;
const PER_TICK = 1;
let started = false;

async function tick(): Promise<void> {
  if (isSmartleadRateLimited() || smartleadUsageInWindow() > LIVE_RESERVE) return;
  try {
    await connectDB();
    const campaigns = await ClientCampaign.find({ smartleadCampaignId: { $ne: null } }).select("id smartleadCampaignId projectId").lean<LocalLite[]>();
    if (campaigns.length === 0) return;
    const snaps = await CampaignSnapshot.find({ localId: { $in: campaigns.map((c) => c.id) } }).select("localId syncedAt requestedAt").lean<Array<{ localId: string; syncedAt?: Date; requestedAt?: Date }>>();
    const snapMap = new Map(snaps.map((s) => [s.localId, s]));
    const now = Date.now();
    const due = campaigns.filter((c) => {
      const s = snapMap.get(c.id);
      if (!s || !s.syncedAt) return true;
      if (s.requestedAt && (!s.syncedAt || new Date(s.requestedAt) > new Date(s.syncedAt))) return true;
      return now - new Date(s.syncedAt).getTime() > FULL_RESYNC_MS;
    });
    // Requested-first so a just-opened campaign syncs next.
    due.sort((a, b) => {
      const sa = snapMap.get(a.id)?.requestedAt ? 1 : 0;
      const sb = snapMap.get(b.id)?.requestedAt ? 1 : 0;
      return sb - sa;
    });
    for (const c of due.slice(0, PER_TICK)) {
      if (isSmartleadRateLimited() || smartleadUsageInWindow() > LIVE_RESERVE) break;
      await syncCampaignSnapshot(c);
    }
  } catch { /* ignore */ }
}

export function startCampaignBackgroundSync(): void {
  if (started) return;
  started = true;
  setInterval(() => { void tick(); }, TICK_MS);
  setTimeout(() => { void tick(); }, 5_000);
}
