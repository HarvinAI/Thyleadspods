import { connectDB } from "@/lib/mongodb";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";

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
  }
}
