import { connectDB } from "@/lib/mongodb";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";

// ONE store for a campaign's headline counters.
//
// These numbers used to be read from two places on two refresh cadences — the campaign
// cards fetched per-campaign analytics directly, while every detail view read
// CampaignSnapshot.analytics written by the worker. Same metric, two copies, so "%
// contacted" drifted between the card and the Performance tab (52% vs 41%).
//
// Now every path that OBTAINS analytics writes them here, and every path that DISPLAYS
// them reads the snapshot. One stored value, so the views cannot disagree.
//
// Counters that only ever grow are merged with max(), so a writer holding an older
// cached copy can never drag the stored value backwards — whichever caller sees the
// newest data wins, regardless of which one runs last.
const MONOTONIC_KEYS = [
  "sent_count",
  "unique_sent_count",
  "open_count",
  "unique_open_count",
  "click_count",
  "unique_click_count",
  "reply_count",
  "unique_reply_count",
  "positive_reply_count",
  "bounce_count",
  "unsubscribed_count",
  "block_count",
] as const;

// Values that legitimately move in both directions (leads get added or removed), so the
// most recently fetched copy wins rather than the largest.
const REPLACE_KEYS = [
  "total_count",
  "drafted_count",
  "campaign_lead_stats",
  "campaign_status",
  "status",
  "name",
  "sequence_count",
] as const;

const num = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function mergeCampaignAnalytics(
  stored: Record<string, unknown> | null | undefined,
  incoming: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!incoming) return stored ?? null;
  if (!stored) return { ...incoming };
  const out: Record<string, unknown> = { ...stored };
  for (const key of MONOTONIC_KEYS) {
    const inc = num(incoming[key]);
    if (inc == null) continue;
    const cur = num(out[key]);
    out[key] = cur == null ? inc : Math.max(cur, inc);
  }
  for (const key of REPLACE_KEYS) {
    if (incoming[key] != null) out[key] = incoming[key];
  }
  return out;
}

// Persist analytics for a campaign, merged with whatever is already stored. Safe to call
// from any path that has fresher numbers (the cards, the worker, a manual refresh).
export async function persistCampaignAnalytics(smartleadCampaignId: number | string, incoming: Record<string, unknown> | null | undefined): Promise<void> {
  const cid = Number(smartleadCampaignId);
  if (!Number.isFinite(cid) || !incoming) return;
  try {
    await connectDB();
    const snaps = await CampaignSnapshot.find({ smartleadCampaignId: cid })
      .select("localId analytics")
      .lean<Array<{ localId: string; analytics?: Record<string, unknown> | null }>>();
    if (snaps.length === 0) return;
    const now = new Date();
    await Promise.all(snaps.map((s) =>
      CampaignSnapshot.updateOne(
        { localId: s.localId },
        { $set: { analytics: mergeCampaignAnalytics(s.analytics, incoming), analyticsSyncedAt: now } },
      ).catch(() => undefined),
    ));
  } catch {
    // Best-effort: never let a stats write break the request that produced it.
  }
}
