import { NextRequest, NextResponse } from "next/server";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import CampaignsListSnapshot from "@/lib/models/campaigns-list-snapshot";
import ClientCampaign from "@/lib/models/client-campaign";
import { fetchAllCampaigns, fetchCampaignAnalytics, getCampaignReplyMetrics, mapLimited } from "@/lib/smartlead";
import { visibleProjectIds, tenancyOf } from "@/lib/tenancy";

const STALE_MS = 5 * 60_000;
const REFRESH_LOCK_TIMEOUT_MS = 2 * 60_000;

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type Row = {
  id: number;
  name: string;
  status: string;
  createdAt: string | null;
  sentCount: number;
  openCount: number;
  clickCount: number;
  replyCount: number;
  bounceCount: number;
  unsubscribedCount: number;
  totalCount: number;
  uniqueOpenCount: number;
  uniqueClickCount: number;
  uniqueReplyCount: number;
  positiveReplyCount: number;
};

// A status set from the dashboard in the last few minutes outranks the Smartlead list,
// which is cached for 2 minutes and lags its own writes. Mirrors the override in
// /api/portal/smartlead so both campaign views agree the moment a status changes.
const STATUS_GRACE_MS = 10 * 60_000;

async function recentlySetStatuses(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    await connectDB();
    const rows = await ClientCampaign.find({
      statusUpdatedAt: { $gte: new Date(Date.now() - STATUS_GRACE_MS) },
    }).select("smartleadCampaignId status").lean<Array<{ smartleadCampaignId?: number; status?: string }>>();
    for (const r of rows) {
      if (r.smartleadCampaignId != null && r.status) out.set(String(r.smartleadCampaignId), r.status);
    }
  } catch { /* fall back to the Smartlead value */ }
  return out;
}

async function buildFreshSnapshot(): Promise<{ campaigns: Row[]; counts: Record<string, number> }> {
  const [campaigns, pinnedStatus] = await Promise.all([fetchAllCampaigns(), recentlySetStatuses()]);
  const rows = await mapLimited(campaigns, async (c) => {
    const id = c.id;
    if (id === undefined) return null;
    const [stats, replyMetrics] = await Promise.all([
      fetchCampaignAnalytics(String(id)).catch(() => null),
      getCampaignReplyMetrics(String(id)).catch(() => ({ uniqueReplyCount: 0, positiveReplyCount: 0 })),
    ]);
    return {
      id,
      name: c.name || `Campaign ${id}`,
      status: (pinnedStatus.get(String(id)) || c.status || stats?.campaign_status || "unknown").toLowerCase(),
      createdAt: c.created_at || null,
      sentCount: stats?.sent_count || 0,
      openCount: stats?.open_count || 0,
      clickCount: stats?.click_count || 0,
      replyCount: stats?.reply_count || 0,
      bounceCount: stats?.bounce_count || 0,
      unsubscribedCount: stats?.unsubscribed_count || 0,
      totalCount: stats?.total_count || 0,
      uniqueOpenCount: stats?.unique_open_count || 0,
      uniqueClickCount: stats?.unique_click_count || 0,
      uniqueReplyCount: replyMetrics.uniqueReplyCount || 0,
      positiveReplyCount: replyMetrics.positiveReplyCount || 0,
    } as Row;
  });
  const filtered = rows.filter((r): r is Row => r !== null);
  filtered.sort((a, b) => {
    const at = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bt = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return bt - at;
  });
  return { campaigns: filtered, counts: countByStatus(filtered) };
}

function countByStatus(rows: Row[]): Record<string, number> {
  return {
    all: rows.length,
    active: rows.filter((c) => c.status === "active").length,
    paused: rows.filter((c) => c.status === "paused").length,
    stopped: rows.filter((c) => c.status === "stopped").length,
    completed: rows.filter((c) => c.status === "completed").length,
    drafted: rows.filter((c) => c.status === "drafted").length,
  };
}

// Background refresher. Acquires a soft lock via `refreshingAt`. Fire-and-forget
// from the GET handler — never awaited by the request.
async function refreshSnapshot(): Promise<void> {
  await connectDB();
  // Try to acquire the lock (skip if another refresh is in flight and fresh).
  const lockCutoff = new Date(Date.now() - REFRESH_LOCK_TIMEOUT_MS);
  const acquired = await CampaignsListSnapshot.updateOne(
    {
      key: "global",
      $or: [
        { refreshingAt: null },
        { refreshingAt: { $lt: lockCutoff } },
      ],
    },
    { $set: { refreshingAt: new Date() } },
    { upsert: true },
  );
  if (acquired.modifiedCount === 0 && acquired.upsertedCount === 0) {
    return; // someone else is refreshing
  }

  try {
    const fresh = await buildFreshSnapshot();
    await CampaignsListSnapshot.updateOne(
      { key: "global" },
      { $set: { campaigns: fresh.campaigns, counts: fresh.counts, updatedAt: new Date(), refreshingAt: null, lastError: "" } },
      { upsert: true },
    );
  } catch (e) {
    await CampaignsListSnapshot.updateOne(
      { key: "global" },
      { $set: { refreshingAt: null, lastError: e instanceof Error ? e.message : "refresh failed" } },
    );
  }
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!(await actorTabAccess(actor, "campaigns"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({ error: "SMARTLEAD_API_KEY missing", campaigns: [] }, { status: 503 });
  }

  await connectDB();
  const force = req.nextUrl.searchParams.get("fresh") === "1";
  const snapshot = await CampaignsListSnapshot.findOne({ key: "global" }).lean<{
    campaigns?: Row[];
    counts?: Record<string, number>;
    updatedAt?: Date | null;
    refreshingAt?: Date | null;
    lastError?: string;
  }>();

  const hasData = snapshot && Array.isArray(snapshot.campaigns) && snapshot.campaigns.length > 0;
  const isStale = !snapshot?.updatedAt || Date.now() - new Date(snapshot.updatedAt).getTime() > STALE_MS;
  const isRefreshing = !!snapshot?.refreshingAt
    && Date.now() - new Date(snapshot.refreshingAt).getTime() < REFRESH_LOCK_TIMEOUT_MS;

  // Force refresh OR no data at all → fetch fresh synchronously.
  if (force || !hasData) {
    try {
      const fresh = await buildFreshSnapshot();
      await CampaignsListSnapshot.updateOne(
        { key: "global" },
        { $set: { campaigns: fresh.campaigns, counts: fresh.counts, updatedAt: new Date(), refreshingAt: null, lastError: "" } },
        { upsert: true },
      );
      return NextResponse.json({
        ...fresh,
        source: "fresh",
        updatedAt: new Date().toISOString(),
      });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error", campaigns: [] }, { status: 502 });
    }
  }

  // Stale-while-revalidate: serve cached, kick off refresh if stale.
  if (isStale && !isRefreshing) {
    void refreshSnapshot();
  }

  // The snapshot can be minutes old, so re-apply any status the user just set before
  // serving it — otherwise pausing a campaign here shows the old badge until the
  // snapshot rebuilds.
  const pinnedStatus = await recentlySetStatuses();
  let rows = (snapshot!.campaigns || []).map((c) => {
    const pinned = pinnedStatus.get(String(c.id));
    return pinned && pinned !== c.status ? { ...c, status: pinned } : c;
  });

  // One snapshot, keyed "global", holding every campaign on the Smartlead account — served
  // to whoever asked. A company admin opening Campaigns got 489 of the agency's. A campaign
  // reaches a tenant only through a project of theirs, so that link is the filter, and no
  // campaigns yet means none rather than all of them.
  const tenancy = await tenancyOf(actor);
  if (tenancy.kind === "enterprise") {
    const pids = await visibleProjectIds(actor);
    const camps = await ClientCampaign.find({ projectId: { $in: pids } })
      .select("smartleadCampaignId").lean<Array<{ smartleadCampaignId?: number }>>();
    const ids = new Set(camps.map((c) => Number(c.smartleadCampaignId)).filter((n) => Number.isFinite(n)));
    rows = ids.size > 0 ? rows.filter((c) => ids.has(Number(c.id))) : [];
  }

  return NextResponse.json({
    campaigns: rows,
    // Counted from the rows this caller may actually see, never the snapshot's global tally.
    counts: countByStatus(rows),
    source: isStale ? "stale" : "cache",
    refreshing: isStale,
    updatedAt: snapshot!.updatedAt?.toISOString?.() || null,
  });
}
