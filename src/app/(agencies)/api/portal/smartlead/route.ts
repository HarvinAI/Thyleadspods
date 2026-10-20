import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { fetchAllCampaigns, fetchCampaignAnalytics, getCampaignReplyMetrics } from "@/lib/smartlead";
import { isDemoProject, demoCampaigns } from "@/lib/thyleads/demo-data";
import { persistCampaignAnalytics } from "@/lib/campaign-analytics-store";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { portalCampaignId } from "@/lib/provider-ids";
import { healLocalStatuses } from "@/lib/campaign-status-local";

const STATUS_GRACE_MS = 30 * 60_000;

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

type ProviderCampaignRow = {
  id: string; name?: string; status?: string;
  activeProvider?: string; providerExternalId?: string; createdAt?: Date;
};

async function providerCampaignsFor(projectId: string) {
  const campaigns = await ClientCampaign.find({
    projectId,
    archived: { $ne: true },
    activeProvider: { $nin: ["", null, "smartlead"] },
    providerExternalId: { $nin: ["", null] },
  }).select("id name status activeProvider providerExternalId createdAt").lean<ProviderCampaignRow[]>();
  if (campaigns.length === 0) return [];

  const snaps = await CampaignSnapshot.find({ localId: { $in: campaigns.map((c) => c.id) } })
    .select("localId analytics totalLeads uniqueReplies positiveReplies")
    .lean<Array<{ localId: string; analytics?: Record<string, unknown> | null; totalLeads?: number; uniqueReplies?: number; positiveReplies?: number }>>();
  const byLocal = new Map(snaps.map((s) => [s.localId, s]));
  const n = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);

  return campaigns.map((c) => {
    const snap = byLocal.get(c.id);
    const a = (snap?.analytics || {}) as Record<string, unknown>;
    return {
      campaign_id: portalCampaignId(c.id),
      name: c.name || "",
      status: String(c.status || "").toUpperCase(),
      created_at: c.createdAt ? new Date(c.createdAt).toISOString() : undefined,
      start_date: c.createdAt ? new Date(c.createdAt).toISOString() : undefined,
      sent_count: n(a.sent_count),
      total_count: n(a.total_count) || (snap?.totalLeads || 0),
      open_count: n(a.unique_open_count) || n(a.open_count),
      unique_open_count: n(a.unique_open_count) || n(a.open_count),
      click_count: n(a.click_count),
      reply_count: n(a.reply_count),
      unique_reply_count: n(a.unique_reply_count) || (snap?.uniqueReplies || 0),
      positive_reply_count: n(a.positive_reply_count) || (snap?.positiveReplies || 0),
      bounce_count: n(a.bounce_count),
      unsubscribed_count: n(a.unsubscribed_count),
      pinned: true,
    };
  });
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

  try {
    const manualSet = new Set(campaignIds);
    const launched = await ClientCampaign.find({
      projectId,
      archived: { $ne: true },
      status: { $in: ["active", "paused", "completed"] },
      smartleadCampaignId: { $gt: 0 },
      activeProvider: { $in: ["", null, "smartlead"] },
    }).select("smartleadCampaignId").lean<Array<{ smartleadCampaignId?: number }>>();
    const unionIds = Array.from(new Set([...manualSet, ...launched.map((c) => String(c.smartleadCampaignId))]));

    if (unionIds.length === 0) {
      const providerOnly = await providerCampaignsFor(projectId);
      return NextResponse.json({
        campaigns: providerOnly,
        totals: providerOnly.length ? aggregateClientTotals(providerOnly) : EMPTY_TOTALS,
        configured: true,
        reason: providerOnly.length ? "provider-only" : "no-campaigns",
        clientName,
      });
    }

    const all = await fetchAllCampaigns();
    const byId = new Map(all.map((c) => [String(c.id), c]));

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

    const recentlySet = await ClientCampaign.find({
      smartleadCampaignId: { $in: unionIds.map(Number).filter(Number.isFinite) },
      statusUpdatedAt: { $gte: new Date(Date.now() - STATUS_GRACE_MS) },
    }).select("smartleadCampaignId status statusUpdatedAt").lean<Array<{ smartleadCampaignId?: number; status?: string }>>();
    const pinnedStatus = new Map<string, string>();
    for (const r of recentlySet) {
      if (r.smartleadCampaignId != null && r.status) pinnedStatus.set(String(r.smartleadCampaignId), r.status);
    }

    void healLocalStatuses(
      unionIds.filter((id) => byId.get(id)?.status).map((id) => ({ id, status: String(byId.get(id)?.status || "") })),
      new Set(pinnedStatus.keys()),
    ).catch(() => undefined);

    const settled = await Promise.all(unionIds.map(async (id) => {
      const meta = byId.get(id);
      try {
        const stats = await fetchCampaignAnalytics(id);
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
    const campaigns = enriched.map((c) => {
      const snap = snapById.get(String(c.campaign_id));
      if (!snap || byId.has(String(c.campaign_id))) return c;
      return {
        ...c,
        unique_reply_count: snap.uniqueReplies ?? c.unique_reply_count,
        positive_reply_count: snap.positiveReplies ?? c.positive_reply_count,
      };
    });
    await Promise.all(campaigns.map((c) => persistCampaignAnalytics(c.campaign_id, c as unknown as Record<string, unknown>)));
    const withProviders = [...campaigns, ...(await providerCampaignsFor(projectId))];
    const totals = aggregateClientTotals(withProviders);
    return NextResponse.json({
      campaigns: withProviders,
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
