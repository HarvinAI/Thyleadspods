import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ExecutionBinding from "@/lib/models/execution-binding";
import { mergeCampaignAnalytics } from "@/lib/campaign-analytics-store";
import { syncCampaignSnapshot } from "@/lib/campaign-sync";
import {
  instantlyConfigured, getInstantlyAnalytics, getInstantlyCampaign,
  listInstantlyCampaignLeads, getInstantlyDaily, getInstantlySteps,
  type InstantlyLead,
} from "@/lib/instantly";
import type { ProviderId } from "@/lib/execution/types";
import { fromInstantlyTemplate } from "@/lib/template-dialects";

type Local = { id: string; projectId?: string; provider: ProviderId; externalId: string };

function instantlyStatusLabel(status: number | undefined): string {
  switch (status) {
    case 1: return "active";
    case 2: return "paused";
    case 3: return "completed";
    case 0: return "planning";
    default: return "";
  }
}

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
      subject: fromInstantlyTemplate(String(v.subject || "")),
      email_body: fromInstantlyTemplate(String(v.body || "")),
      sequence_variants: variants.map((x) => ({
        subject: fromInstantlyTemplate(String(x.subject || "")),
        email_body: fromInstantlyTemplate(String(x.body || "")),
      })),
    };
  });
}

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
    let probe: Awaited<ReturnType<typeof getInstantlyCampaign>> | null = null;
    try {
      probe = await getInstantlyCampaign(local.externalId);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (!/404|campaign not found/i.test(msg)) throw e;
      await ClientCampaign.updateOne(
        { id: local.id },
        { $unset: { activeProvider: "", providerExternalId: "" } },
      ).catch(() => undefined);
      await ExecutionBinding.deleteMany({
        kind: "campaign", provider: local.provider, externalId: local.externalId,
      }).catch(() => undefined);
      await CampaignSnapshot.updateOne(
        { localId: local.id },
        { $set: { syncingAt: null, lastError: "campaign no longer exists on instantly" } },
      ).catch(() => undefined);
      return false;
    }

    const [analytics, campaign, leads, daily, steps] = await Promise.all([
      getInstantlyAnalytics(local.externalId).catch(() => null),
      Promise.resolve(probe),
      listInstantlyCampaignLeads(local.externalId, 5000).catch(() => [] as InstantlyLead[]),
      getInstantlyDaily(local.externalId),
      getInstantlySteps(local.externalId),
    ]);

    const sequences = toSnapshotSequences(campaign);
    const leadSample = leads.map(toSnapshotLead);

    const reportedTotal = Number(analytics?.leads_count ?? analytics?.contacted_count) || 0;
    const contacted = Number(analytics?.contacted_count) || 0;
    const bounced = Number(analytics?.bounced_count) || 0;
    const leadTotal = Math.max(reportedTotal, leads.length);

    const mapped: Record<string, number> = {
      sent_count: Number(analytics?.emails_sent_count) || 0,
      open_count: Number(analytics?.open_count_unique ?? analytics?.open_count) || 0,
      reply_count: Number(analytics?.reply_count_unique ?? analytics?.reply_count) || 0,
      bounce_count: Number(analytics?.bounced_count) || 0,
      unsubscribed_count: Number(analytics?.unsubscribed_count) || 0,
      click_count: 0,
      unique_open_count: Number(analytics?.open_count_unique ?? analytics?.open_count) || 0,
      unique_reply_count: Number(analytics?.reply_count_unique ?? analytics?.reply_count) || 0,
      positive_reply_count: Number(analytics?.total_interested) || 0,
      total_count: leadTotal,
      sequence_count: sequences.length,
    };

    const prev = await CampaignSnapshot.findOne({ localId: local.id }).select("analytics").lean<{ analytics?: unknown } | null>();
    const analyticsSafe = mergeCampaignAnalytics(prev?.analytics as Record<string, unknown> | null, mapped);

    const emailAccounts = (campaign?.email_list || []).map((email) => ({
      fromEmail: String(email), fromName: "", smtpOk: true, imapOk: true, blocked: false,
    }));

    const dailyReach = daily
      .map((d) => ({ date: String(d.date || ""), sent: Number(d.sent) || 0, replied: Number(d.replies) || 0 }))
      .filter((d) => d.date);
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
          leadStatusCounts: {
            blocked: bounced,
            inProgress: Math.max(0, (contacted || leadTotal) - bounced),
            completed: 0,
            notStarted: Math.max(0, leadTotal - (contacted || leadTotal)),
          },
          totalLeads: leadTotal,
          uniqueReplies: Number(analytics?.reply_count_unique ?? analytics?.reply_count) || 0,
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

    const providerName = String(campaign?.name || "").trim();
    const status = instantlyStatusLabel(campaign?.status);
    const row = await ClientCampaign.findOne({ id: local.id }).select("name").lean<{ name?: string } | null>();
    const localName = String(row?.name || "").trim();
    const isCohortOf = !!localName && providerName.startsWith(localName) && providerName.length > localName.length;
    const name = providerName && !isCohortOf ? providerName : "";
    if (name || status) {
      await ClientCampaign.updateOne(
        { id: local.id },
        { $set: { ...(name ? { name } : {}), ...(status ? { status } : {}) } },
      ).catch(() => undefined);
    }
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "instantly sync failed";
    if (/404|campaign not found/i.test(msg)) {
      await ClientCampaign.updateOne(
        { id: local.id },
        { $unset: { activeProvider: "", providerExternalId: "" } },
      ).catch(() => undefined);
      await ExecutionBinding.deleteMany({
        kind: "campaign", provider: local.provider, externalId: local.externalId,
      }).catch(() => undefined);
    }
    await CampaignSnapshot.updateOne(
      { localId: local.id },
      { $set: { syncingAt: null, lastError: msg } },
    ).catch(() => undefined);
    return false;
  }
}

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

export async function syncProviderSnapshot(local: Local): Promise<boolean> {
  if (local.provider === "instantly") return syncInstantly(local);
  return syncCampaignSnapshot({ id: local.id, smartleadCampaignId: Number(local.externalId), projectId: local.projectId });
}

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
      break;
    }
  } catch {
  }
}

export function startInstantlyBackgroundSync(): void {
  if (started) return;
  started = true;
  setInterval(() => { void tick(); }, TICK_MS);
  void tick();
}
