import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { isDemoCampaignLocalId, demoCampaignSeqBreakup } from "@/lib/demo-data";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

// DB-only: everything the Analytics tab plots — per-step sequence breakup, the per-day
// reach series, the lead-status split and the sender reputations — all from the
// worker-maintained snapshot, so the tab never touches the sending platform.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (isDemoCampaignLocalId(id)) return NextResponse.json(demoCampaignSeqBreakup(id));
  await connectDB();
  const snap = await CampaignSnapshot.findOne({ localId: id })
    .select("sequenceBreakup dailyReach statsSampled syncedAt analytics emailAccounts totalLeads leadStatusCounts uniqueReplies positiveReplies")
    .lean<{
      sequenceBreakup?: unknown[];
      dailyReach?: unknown[];
      statsSampled?: boolean;
      syncedAt?: Date;
      analytics?: Record<string, unknown> | null;
      emailAccounts?: Array<Record<string, unknown>>;
      totalLeads?: number;
      leadStatusCounts?: Record<string, number>;
      uniqueReplies?: number;
      positiveReplies?: number;
    } | null>();

  const a = (snap?.analytics || {}) as Record<string, unknown>;
  const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  // Smartlead reports warm-up reputation as "67%" — parse to a number for bucketing.
  const reputations = (snap?.emailAccounts || [])
    .map((acct) => {
      const raw = acct.warmupReputation;
      if (raw == null || raw === "") return null;
      const n = Number(String(raw).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) ? n : null;
    })
    .filter((n): n is number => n != null);

  const leadStats = (a.campaign_lead_stats && typeof a.campaign_lead_stats === "object"
    ? a.campaign_lead_stats
    : {}) as Record<string, unknown>;

  return NextResponse.json({
    configured: true,
    syncing: !snap?.syncedAt,
    sequenceBreakup: snap?.sequenceBreakup || [],
    dailyReach: snap?.dailyReach || [],
    // What the mailboxes on this campaign can send in a day — the input to the chart's
    // send-forecast bar. Sent as one number rather than the whole mailbox list, which the
    // Analytics tab has no other use for.
    dailyCapacity: (snap?.emailAccounts || []).reduce((n, acct) => n + num((acct as Record<string, unknown>).dailyLimit), 0),
    statsSampled: !!snap?.statsSampled,
    totals: {
      sent: num(a.sent_count),
      uniqueSent: num(a.unique_sent_count) || num(a.sent_count),
      opened: num(a.unique_open_count) || num(a.open_count),
      clicked: num(a.unique_click_count) || num(a.click_count),
      replied: num(snap?.uniqueReplies) || num(a.reply_count),
      positive: num(snap?.positiveReplies),
      bounced: num(a.bounce_count),
      unsubscribed: num(a.unsubscribed_count),
      totalLeads: num(leadStats.total) || num(snap?.totalLeads),
      sequenceCount: num(a.sequence_count),
    },
    leadStats: {
      total: num(leadStats.total) || num(snap?.totalLeads),
      notStarted: num(leadStats.notStarted),
      inProgress: num(leadStats.inprogress),
      completed: num(leadStats.completed),
      blocked: num(leadStats.blocked),
      paused: num(leadStats.paused),
      stopped: num(leadStats.stopped),
      interested: num(leadStats.interested),
    },
    senderHealth: {
      total: reputations.length,
      high: reputations.filter((n) => n >= 90).length,
      mid: reputations.filter((n) => n >= 70 && n < 90).length,
      low: reputations.filter((n) => n < 70).length,
    },
  });
}
