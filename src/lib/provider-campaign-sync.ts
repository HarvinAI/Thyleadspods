import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { mergeCampaignAnalytics } from "@/lib/campaign-analytics-store";
import { syncCampaignSnapshot } from "@/lib/campaign-sync";
import {
  instantlyConfigured, getInstantlyAnalytics, getInstantlyCampaign,
  listInstantlyCampaignLeads, getInstantlyDaily, getInstantlySteps,
  type InstantlyLead,
} from "@/lib/instantly";
import type { ProviderId } from "@/lib/execution/types";

/**
 * Campaign counters from whichever platform the campaign actually runs on.
 *
 * Every screen in this app reads its campaign numbers from one place — the
 * CampaignSnapshot row — and nothing downstream knows or cares which platform filled it.
 * That is deliberate: the card, Campaign Details, the reports and the Command Center
 * funnel all agree because they are reading the same row. So a second provider does not
 * get a second display path; it gets a writer into the same row.
 *
 * Instantly's numbers are mapped onto Smartlead's field names for that reason. They are
 * not Smartlead's names because Smartlead is special — they are the snapshot's names, and
 * every reader already speaks them.
 */

type Local = { id: string; projectId?: string; provider: ProviderId; externalId: string };

/** 0 draft · 1 active · 2 paused · 3 completed — Instantly's own numbering. */
function instantlyStatusLabel(status: number | undefined): string {
  switch (status) {
    case 1: return "active";
    case 2: return "paused";
    case 3: return "completed";
    case 0: return "planning";
    default: return "";
  }
}


/**
 * Instantly's sequence, in the shape every screen here already reads.
 *
 * Two differences matter and both corrupt a sequence quietly if missed. Their step nests
 * its copy in `variants`, and their `delay` is the wait AFTER this email — where this app
 * and Smartlead both mean the wait BEFORE it. So the delays shift by one on the way in,
 * and step 1 always waits nothing.
 */
function toSnapshotSequences(campaign: { sequences?: unknown[] } | null): Array<Record<string, unknown>> {
  const seq = Array.isArray(campaign?.sequences) ? (campaign!.sequences[0] as { steps?: unknown[] } | undefined) : undefined;
  const steps = Array.isArray(seq?.steps) ? (seq!.steps as Array<Record<string, unknown>>) : [];
  return steps.map((st, i) => {
    const variants = Array.isArray(st.variants) ? (st.variants as Array<Record<string, unknown>>) : [];
    const v = variants[0] || {};
    const leadingDelay = i === 0 ? 0 : Number((steps[i - 1] as Record<string, unknown>)?.delay) || 0;
    return {
      id: `step-${i + 1}`,
      seq_number: i + 1,
      seq_delay_details: { delay_in_days: leadingDelay },
      subject: String(v.subject || ""),
      email_body: String(v.body || ""),
      sequence_variants: variants.map((x) => ({ subject: String(x.subject || ""), email_body: String(x.body || "") })),
    };
  });
}

/** A lead as the Lead List renders it. */
function toSnapshotLead(l: InstantlyLead): Record<string, unknown> {
  const replies = Number(l.email_reply_count) || 0;
  return {
    leadId: String(l.id || ""),
    email: String(l.email || ""),
    firstName: String(l.first_name || ""),
    lastName: String(l.last_name || ""),
    company: String(l.company_name || ""),
    title: String(l.job_title || ""),
    domain: String(l.company_domain || l.website || ""),
    // Instantly reports per-lead opens and replies but no per-lead send count, so the
    // column stays empty rather than being invented from the campaign total.
    sentCount: 0,
    opened: (Number(l.email_open_count) || 0) > 0,
    replied: replies > 0,
    repliedCount: replies,
    lastRepliedAt: null,
    status: replies > 0 ? "Replied" : "",
  };
}

async function syncInstantly(local: Local): Promise<boolean> {
  if (!instantlyConfigured()) return false;
  await connectDB();
  await CampaignSnapshot.updateOne(
    { localId: local.id },
    { $set: { projectId: local.projectId || "", syncingAt: new Date() } },
    { upsert: true },
  );

  try {
    const [analytics, campaign, leads, daily, steps] = await Promise.all([
      getInstantlyAnalytics(local.externalId).catch(() => null),
      getInstantlyCampaign(local.externalId).catch(() => null),
      listInstantlyCampaignLeads(local.externalId, 500).catch(() => [] as InstantlyLead[]),
      getInstantlyDaily(local.externalId),
      getInstantlySteps(local.externalId),
    ]);

    // Mapped onto the snapshot's vocabulary. `reply_count` takes the UNIQUE count when
    // Instantly reports one: a reader counting replies means people, not messages, and
    // the Smartlead side of this field has always been unique too.
    const sequences = toSnapshotSequences(campaign);
    const leadSample = leads.map(toSnapshotLead);

    const mapped: Record<string, number> = {
      sent_count: Number(analytics?.emails_sent_count) || 0,
      open_count: Number(analytics?.open_count_unique ?? analytics?.open_count) || 0,
      reply_count: Number(analytics?.reply_count_unique ?? analytics?.reply_count) || 0,
      bounce_count: Number(analytics?.bounced_count) || 0,
      unsubscribed_count: Number(analytics?.unsubscribed_count) || 0,
      click_count: 0,
      // Readers that prefer the unique variant (the card, Performance) fall back to the
      // gross one when it is absent, which for Instantly would read as zero opens on a
      // campaign that has them. Instantly's counts are already unique, so say so.
      unique_open_count: Number(analytics?.open_count_unique ?? analytics?.open_count) || 0,
      unique_reply_count: Number(analytics?.reply_count_unique ?? analytics?.reply_count) || 0,
      positive_reply_count: Number(analytics?.total_interested) || 0,
      total_count: leads.length || Number(analytics?.leads_count ?? analytics?.contacted_count) || 0,
      sequence_count: sequences.length,
    };

    const prev = await CampaignSnapshot.findOne({ localId: local.id }).select("analytics").lean<{ analytics?: unknown } | null>();
    // Merged, not overwritten: the counters are monotonic across this app, and a provider
    // answering a rate limit with zeros must never walk a campaign's totals backwards.
    const analyticsSafe = mergeCampaignAnalytics(prev?.analytics as Record<string, unknown> | null, mapped);

    const emailAccounts = (campaign?.email_list || []).map((email) => ({
      fromEmail: String(email), fromName: "", smtpOk: true, imapOk: true, blocked: false,
    }));

    const dailyReach = daily
      .map((d) => ({ date: String(d.date || ""), sent: Number(d.sent) || 0, replied: Number(d.replies) || 0 }))
      .filter((d) => d.date);
    // Per-step numbers when Instantly has them; otherwise the steps themselves, at zero,
    // so the breakdown shows the sequence that exists rather than an empty tab.
    const sequenceBreakup = steps.length > 0
      ? steps.map((s2, i) => ({
          step: Number(s2.step) || i + 1,
          sent: Number(s2.sent) || 0,
          opened: Number(s2.opened) || 0,
          replied: Number(s2.replies) || 0,
          bounced: Number(s2.bounced) || 0,
          unsubscribed: Number(s2.unsubscribed) || 0,
        }))
      : sequences.map((_, i) => ({ step: i + 1, sent: 0, opened: 0, replied: 0, bounced: 0, unsubscribed: 0 }));
    const repliedLeads = leadSample.filter((l) => l.replied).length;

    await CampaignSnapshot.updateOne(
      { localId: local.id },
      {
        $set: {
          projectId: local.projectId || "",
          analytics: analyticsSafe,
          emailAccounts,
          sequenceBreakup,
          dailyReach,
          leadSample,
          coverageDomains: Array.from(new Set(leadSample.map((l) => String(l.domain || "")).filter(Boolean))),
          positiveReplies: Number(analytics?.total_interested) || 0,
          leadStatusCounts: { total: leads.length, replied: repliedLeads },
          // The overview carries no lead total — only how many have been contacted. Rather
          // than page the whole lead list on every tick for a number nothing depends on,
          // the contacted count stands in and says what it is.
          totalLeads: leads.length || Number(analytics?.leads_count ?? analytics?.contacted_count) || 0,
          uniqueReplies: Number(analytics?.reply_count_unique ?? analytics?.reply_count) || 0,
          // Instantly's campaign object carries the schedule and the sequence; the parts
          // this app renders are read from it directly rather than re-derived.
          schedule: campaign?.campaign_schedule ?? null,
          sequences,
          syncedAt: new Date(),
          syncingAt: null,
          requestedAt: null,
          lastError: "",
        },
      },
      { upsert: true },
    );

    // The provider is the authority on its own campaign's name and state; a campaign
    // adopted from a dashboard has whatever placeholder the adopter typed until this runs.
    const name = String(campaign?.name || "").trim();
    const status = instantlyStatusLabel(campaign?.status);
    if (name || status) {
      await ClientCampaign.updateOne(
        { id: local.id },
        { $set: { ...(name ? { name } : {}), ...(status ? { status } : {}) } },
      ).catch(() => undefined);
    }
    return true;
  } catch (e) {
    await CampaignSnapshot.updateOne(
      { localId: local.id },
      { $set: { syncingAt: null, lastError: e instanceof Error ? e.message : "instantly sync failed" } },
    ).catch(() => undefined);
    return false;
  }
}


/**
 * Where a campaign runs, if anywhere — the one question the read paths should ask.
 *
 * They used to ask "does it have a Smartlead id?", which is the same question only while
 * Smartlead is the only platform. An Instantly campaign answered no, so its snapshot was
 * never read and a campaign with leads, a sequence and four mailboxes rendered as an
 * empty draft.
 */
export function externalRefOf(
  c: { smartleadCampaignId?: number | null; activeProvider?: string; providerExternalId?: string } | null | undefined,
): { provider: ProviderId; externalId: string } | null {
  if (!c) return null;
  const provider = String(c.activeProvider || "").trim();
  const externalId = String(c.providerExternalId || "").trim();
  if (provider && externalId) return { provider: provider as ProviderId, externalId };
  if (c.smartleadCampaignId) return { provider: "smartlead", externalId: String(c.smartleadCampaignId) };
  return null;
}

/** One campaign's counters, from whichever platform it runs on. */
export async function syncProviderSnapshot(local: Local): Promise<boolean> {
  if (local.provider === "instantly") return syncInstantly(local);
  // Smartlead already has a sync of its own, and it does considerably more than counters
  // (sequences, lead sample, per-step breakup); this must not become a second one.
  return syncCampaignSnapshot({ id: local.id, smartleadCampaignId: Number(local.externalId), projectId: local.projectId });
}

// --- Background refresh ---------------------------------------------------------------

const TICK_MS = 60_000;
const RESYNC_MS = 10 * 60_000;
let started = false;

async function tick(): Promise<void> {
  if (!instantlyConfigured()) return;
  try {
    await connectDB();
    const campaigns = await ClientCampaign.find({ activeProvider: "instantly", providerExternalId: { $nin: ["", null] } })
      .select("id projectId providerExternalId")
      .lean<Array<{ id: string; projectId?: string; providerExternalId?: string }>>();
    if (campaigns.length === 0) return;

    const snaps = await CampaignSnapshot.find({ localId: { $in: campaigns.map((c) => c.id) } })
      .select("localId syncedAt requestedAt")
      .lean<Array<{ localId: string; syncedAt?: Date; requestedAt?: Date }>>();
    const byId = new Map(snaps.map((s) => [s.localId, s]));
    const now = Date.now();

    for (const c of campaigns) {
      const s = byId.get(c.id);
      const due = !s?.syncedAt
        || (s.requestedAt && new Date(s.requestedAt) > new Date(s.syncedAt))
        || now - new Date(s.syncedAt).getTime() > RESYNC_MS;
      if (!due) continue;
      await syncInstantly({ id: c.id, projectId: c.projectId, provider: "instantly", externalId: String(c.providerExternalId) });
      // One per tick, like the Smartlead loop: these are somebody else's rate limits.
      break;
    }
  } catch {
    // A failed tick is not worth crashing the worker for; the next one tries again.
  }
}

/** Runs on the worker only, alongside the Smartlead loop. */
export function startInstantlyBackgroundSync(): void {
  if (started) return;
  started = true;
  setInterval(() => { void tick(); }, TICK_MS);
  void tick();
}
