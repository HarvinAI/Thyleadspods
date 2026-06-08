import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import {
  fetchCampaignAnalytics,
  fetchCampaignEmailAccounts,
  fetchCampaignStatistics,
  getCampaignReplyMetrics,
} from "@/lib/smartlead";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

type SeqRow = { step: number; sent: number; opened: number; clicked: number; replied: number; bounced: number; unsubscribed: number };
type DayRow = { date: string; sent: number; opened: number; clicked: number; replied: number; bounced: number };

function dayKey(iso?: string): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toISOString().slice(0, 10);
}

// Sender accounts + per-sequence-step breakup + daily reach for a campaign.
// Smartlead has no native per-step rollup, so we aggregate /statistics rows
// (bounded for very large campaigns; flagged as sampled when capped).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await connectDB();
  const { id } = await params;
  const campaign = await ClientCampaign.findOne({ id }).lean<{ smartleadCampaignId?: number | null } | null>();
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const slId = campaign.smartleadCampaignId;
  if (!slId) return NextResponse.json({ configured: false });

  const cid = String(slId);
  const [analytics, replyMetrics, emailAccountsRaw] = await Promise.all([
    fetchCampaignAnalytics(cid).catch(() => null),
    getCampaignReplyMetrics(cid).catch(() => ({ uniqueReplyCount: 0, positiveReplyCount: 0 })),
    fetchCampaignEmailAccounts(cid).catch(() => []),
  ]);

  // Aggregate /statistics into per-step and per-day buckets (bounded).
  const MAX_PAGES = 40;
  const seq = new Map<number, SeqRow>();
  const days = new Map<string, DayRow>();
  let rowsSeen = 0;
  let sampled = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const resp = await fetchCampaignStatistics(cid, { limit: 100, offset: page * 100 }).catch(() => null);
    const rows = (resp?.data as Array<Record<string, unknown>> | undefined) || [];
    if (rows.length === 0) break;
    for (const r of rows) {
      rowsSeen++;
      const step = Number(r.sequence_number) || 1;
      if (!seq.has(step)) seq.set(step, { step, sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0, unsubscribed: 0 });
      const s = seq.get(step)!;
      const sentT = r.sent_time as string | undefined;
      if (sentT) s.sent++;
      if (r.open_time) s.opened++;
      if (r.click_time) s.clicked++;
      if (r.reply_time) s.replied++;
      if (r.is_bounced) s.bounced++;
      if (r.is_unsubscribed) s.unsubscribed++;
      const dk = dayKey(sentT);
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
    if (rows.length < 100) break;
    if (page === MAX_PAGES - 1) sampled = true;
  }

  const emailAccounts = (emailAccountsRaw || []).map((a) => ({
    fromName: a.from_name || "",
    fromEmail: a.from_email || a.username || "",
    dailyLimit: a.message_per_day || 0,
    dailySent: a.warmup_details?.daily_sent_count ?? a.daily_sent_count ?? 0,
    minTimeGap: a.daily_rampup || 0,
    smtpOk: a.is_smtp_success !== false,
    imapOk: a.is_imap_success !== false,
    warmupStatus: a.warmup_details?.status || a.status || "",
    warmupReputation: a.warmup_details?.warmup_reputation ?? null,
    blocked: !!(a.is_blocked || a.is_banned),
    issue: a.mailbox_issue || a.smtp_failure_reason || a.imap_failure_reason || "",
  }));

  const sequenceBreakup = Array.from(seq.values()).sort((x, y) => x.step - y.step);
  const dailyReach = Array.from(days.values()).sort((x, y) => x.date.localeCompare(y.date)).slice(-14);

  return NextResponse.json({
    configured: true,
    analytics,
    replyMetrics,
    emailAccounts,
    sequenceBreakup,
    dailyReach,
    statsRowsSeen: rowsSeen,
    statsSampled: sampled,
  });
}
