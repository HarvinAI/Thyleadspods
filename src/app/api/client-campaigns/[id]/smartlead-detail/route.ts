import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import { fetchCampaignAnalytics, fetchCampaignEmailAccounts } from "@/lib/smartlead";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// FAST campaign detail: analytics totals + sender email accounts (2 Smartlead
// calls, in parallel, shared-cached). The heavy per-step stats aggregation lives
// in the separate /sequence-breakup route so the sender-accounts table never
// waits behind it.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await connectDB();
  const { id } = await params;
  const campaign = await ClientCampaign.findOne({ id }).lean<{ smartleadCampaignId?: number | null } | null>();
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const slId = campaign.smartleadCampaignId;
  if (!slId) return NextResponse.json({ configured: false, emailAccounts: [] });
  const cid = String(slId);

  const data = await wrap(`camp-fast:${cid}`, 3 * 60_000, async () => {
    const [analytics, accountsRaw] = await Promise.all([
      fetchCampaignAnalytics(cid).catch(() => null),
      fetchCampaignEmailAccounts(cid).catch(() => []),
    ]);
    const emailAccounts = (accountsRaw || []).map((a) => ({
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
    return { analytics, emailAccounts };
  });

  return NextResponse.json({ configured: true, ...data });
}
