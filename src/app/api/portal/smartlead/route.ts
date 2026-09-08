import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { fetchAllCampaigns, fetchCampaignAnalytics, getCampaignReplyMetrics } from "@/lib/smartlead";
import { isDemoProject, demoCampaigns } from "@/lib/demo-data";
import { persistCampaignAnalytics } from "@/lib/campaign-analytics-store";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";

// How long a user-set status outranks the Smartlead list. Long enough to cover the
// list's 2-minute cache plus their API's own propagation lag; short enough that a
// status changed directly in Smartlead still wins soon after.
const STATUS_GRACE_MS = 10 * 60_000;

const EMPTY_TOTALS = {
  sent: 0, replies: 0, uniqueReplies: 0, positiveReplies: 0, bounces: 0, unsubscribes: 0,
  replyRate: 0, uniqueReplyRate: 0, positiveReplyRate: 0, bounceRate: 0, unsubscribeRate: 0,
};

async function enrichWithReplyMetrics<T extends { campaign_id?: number; id?: number }>(rows: T[]): Promise<Array<T & { unique_reply_count: number; positive_reply_count: number }>> {
  return Promise.all(rows.map(async (r) => {
    const id = r.campaign_id ?? r.id;
    if (id == null) return { ...r, unique_reply_count: 0, positive_reply_count: 0 };
    const { uniqueReplyCount, positiveReplyCount } = await getCampaignReplyMetrics(String(id)).catch(() => ({ uniqueReplyCount: 0, positiveReplyCount: 0 }));
    return { ...r, unique_reply_count: uniqueReplyCount, positive_reply_count: positiveReplyCount };
  }));
}

function aggregateClientTotals(rows: Array<{ sent_count?: number; reply_count?: number; bounce_count?: number; unsubscribed_count?: number; unique_reply_count?: number; positive_reply_count?: number }>) {
  const n = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
  const totals = rows.reduce((acc, r) => {
    acc.sent += n(r.sent_count);
    acc.replies += n(r.reply_count);
    acc.uniqueReplies += n(r.unique_reply_count);
    acc.positiveReplies += n(r.positive_reply_count);
    acc.bounces += n(r.bounce_count);
    acc.unsubscribes += n(r.unsubscribed_count);
    return acc;
  }, { sent: 0, replies: 0, uniqueReplies: 0, positiveReplies: 0, bounces: 0, unsubscribes: 0 });
  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);
  return {
    ...totals,
    replyRate: pct(totals.replies, totals.sent),
    uniqueReplyRate: pct(totals.uniqueReplies, totals.sent),
    positiveReplyRate: pct(totals.positiveReplies, totals.sent),
    bounceRate: pct(totals.bounces, totals.sent),
    unsubscribeRate: pct(totals.unsubscribes, totals.sent),
  };
}

export async function GET(req: NextRequest) {
  const projectId = req.nextUrl.searchParams.get("projectId");
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  if (isDemoProject(projectId)) return NextResponse.json(demoCampaigns());

  await connectDB();
  const project = await Project.findOne({ id: projectId }).lean<{ smartleadCampaignIds?: string[]; clientName?: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const campaignIds = (project.smartleadCampaignIds || []).map((s) => String(s).trim()).filter(Boolean);
  const clientName = (project.clientName || "").trim();
  const hasKey = !!process.env.SMARTLEAD_API_KEY;

  if (!hasKey) {
    return NextResponse.json({
      error: "SMARTLEAD_API_KEY missing on server",
      campaigns: [],
      totals: EMPTY_TOTALS,
      configured: false,
      reason: "no-key",
    }, { status: 503 });
  }

  // Show ONLY the campaigns explicitly pinned to this client via smartleadCampaignIds.
  // No auto name-matching: an empty pin list shows nothing, and a campaign can never
  // leak into the wrong client from a loose substring match on the client name.
  try {
    const manualSet = new Set(campaignIds);
    const unionIds = Array.from(manualSet);

    if (unionIds.length === 0) {
      return NextResponse.json({
        campaigns: [],
        totals: EMPTY_TOTALS,
        configured: true,
        reason: "no-campaigns",
        clientName,
      });
    }

    const all = await fetchAllCampaigns();
    const byId = new Map(all.map((c) => [String(c.id), c]));

    /**
     * What we know about a campaign ourselves, for when the platform does not.
     *
     * A pinned id the platform's list has never heard of used to render as
     * "Campaign 900001 / unknown" with no counters — which is what a campaign built here
     * looks like, and also what a real one looks like after somebody deletes it over
     * there. We hold the name, the status and a synced copy of the analytics either way,
     * so there is no reason to show a placeholder.
     */
    const numericIds = unionIds.map(Number).filter(Number.isFinite);
    const [localRows, snapRows] = await Promise.all([
      ClientCampaign.find({ smartleadCampaignId: { $in: numericIds } })
        .select("smartleadCampaignId name status")
        .lean<Array<{ smartleadCampaignId?: number; name?: string; status?: string }>>(),
      CampaignSnapshot.find({ smartleadCampaignId: { $in: numericIds } })
        .select("smartleadCampaignId analytics uniqueReplies positiveReplies")
        .lean<Array<{ smartleadCampaignId?: number; analytics?: Record<string, number>; uniqueReplies?: number; positiveReplies?: number }>>(),
    ]);
    const localById = new Map(localRows.filter((r) => r.smartleadCampaignId != null).map((r) => [String(r.smartleadCampaignId), r]));
    const snapById = new Map(snapRows.filter((r) => r.smartleadCampaignId != null).map((r) => [String(r.smartleadCampaignId), r]));

    // A status the user set in the last few minutes outranks whatever the (cached, and
    // slightly lagging) Smartlead list reports. Every view that renders a campaign
    // status reads this endpoint, so applying the override here fixes all of them at
    // once instead of each screen doing its own reconciliation.
    const recentlySet = await ClientCampaign.find({
      smartleadCampaignId: { $in: unionIds.map(Number).filter(Number.isFinite) },
      statusUpdatedAt: { $gte: new Date(Date.now() - STATUS_GRACE_MS) },
    }).select("smartleadCampaignId status statusUpdatedAt").lean<Array<{ smartleadCampaignId?: number; status?: string }>>();
    const pinnedStatus = new Map<string, string>();
    for (const r of recentlySet) {
      if (r.smartleadCampaignId != null && r.status) pinnedStatus.set(String(r.smartleadCampaignId), r.status);
    }

    const settled = await Promise.all(unionIds.map(async (id) => {
      const meta = byId.get(id);
      try {
        const stats = await fetchCampaignAnalytics(id);
        // An id the platform's list does not contain gets zeros from its analytics call
        // rather than an error, so "did that call fail" is the wrong question — whether it
        // knows the campaign at all is the right one.
        const snapA = meta ? null : snapById.get(id);
        return {
          ...(snapA?.analytics || {}),
          ...(meta ? stats : {}),
          campaign_id: Number(id),
          name: meta?.name || localById.get(id)?.name || stats.campaign_name || `Campaign ${id}`,
          status: pinnedStatus.get(id) || meta?.status || localById.get(id)?.status || stats.campaign_status || "unknown",
          created_at: meta?.created_at,
          start_date: meta?.start_date,
          pinned: manualSet.has(id),
        };
      } catch {
        // Analytics failing must not make the campaign disappear. A pinned campaign is
        // an explicit choice by the admin, so it is still rendered — with zeroed
        // counters — using whatever the campaign list already told us. Dropping the row
        // meant a paused or completed campaign could be pinned and simply never show up,
        // with nothing anywhere to say why.
        const local = localById.get(id);
        if (!meta && !local) return null;
        const snap = snapById.get(id)?.analytics || {};
        const haveSnap = Object.keys(snap).length > 0;
        return {
          ...snap,
          unique_reply_count: snapById.get(id)?.uniqueReplies ?? 0,
          positive_reply_count: snapById.get(id)?.positiveReplies ?? 0,
          campaign_id: Number(id),
          name: meta?.name || local?.name || `Campaign ${id}`,
          status: pinnedStatus.get(id) || meta?.status || local?.status || "unknown",
          created_at: meta?.created_at,
          start_date: meta?.start_date,
          pinned: manualSet.has(id),
          statsUnavailable: !haveSnap,
        } as unknown as Awaited<ReturnType<typeof fetchCampaignAnalytics>> & Record<string, unknown>;
      }
    }));
    const base = settled.filter((c): c is NonNullable<typeof c> => c !== null);
    const enriched = await enrichWithReplyMetrics(base);
    // enrichWithReplyMetrics asks the platform for unique/positive replies, which is zero
    // for a campaign it does not have. Our own counts stand for those.
    const campaigns = enriched.map((c) => {
      const snap = snapById.get(String(c.campaign_id));
      if (!snap || byId.has(String(c.campaign_id))) return c;
      return {
        ...c,
        unique_reply_count: snap.uniqueReplies ?? c.unique_reply_count,
        positive_reply_count: snap.positiveReplies ?? c.positive_reply_count,
      };
    });
    // These cards are usually the freshest numbers in the app — store them so every other
    // view (Performance, Analytics, reports) renders the SAME figures instead of its own copy.
    await Promise.all(campaigns.map((c) => persistCampaignAnalytics(c.campaign_id, c as unknown as Record<string, unknown>)));
    const totals = aggregateClientTotals(campaigns);
    return NextResponse.json({
      campaigns,
      totals,
      configured: true,
      source: "manual",
      clientName,
    });
  } catch (e) {
    return NextResponse.json({
      error: e instanceof Error ? e.message : "Sending platform error",
      campaigns: [],
      totals: EMPTY_TOTALS,
      configured: false,
      reason: "fetch-failed",
    }, { status: 502 });
  }
}
