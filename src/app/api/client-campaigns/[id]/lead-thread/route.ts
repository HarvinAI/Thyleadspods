import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/**
 * The conversation with one lead, as it stands inside this campaign.
 *
 * Campaign Details could show what was sent to a lead but not what came back, so a reply
 * meant leaving the campaign and hunting for the person in the Inbox. This returns the
 * thread the inbox already stores, scoped to the campaign in the URL — a lead's reply on
 * a different campaign is a different conversation and is not reachable from here.
 *
 * DB-only, deliberately: the inbox webhook writes replies as they arrive, so there is
 * nothing a live provider call would add except a request that can hang. If the thread
 * has not been synced yet the answer is simply "no reply", which is what the panel shows.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const email = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase();
  const leadId = (req.nextUrl.searchParams.get("leadId") || "").trim();
  if (!email && !leadId) return NextResponse.json({ error: "email or leadId required" }, { status: 400 });

  await connectDB();

  const snap = await CampaignSnapshot.findOne({ localId: id }).select("smartleadCampaignId").lean<{ smartleadCampaignId?: number } | null>();
  let campaignId = Number(snap?.smartleadCampaignId) || 0;
  if (!campaignId) {
    const campaign = await ClientCampaign.findOne({ id }).select("smartleadCampaignId").lean<{ smartleadCampaignId?: number | null } | null>();
    campaignId = Number(campaign?.smartleadCampaignId) || 0;
  }
  if (!campaignId) return NextResponse.json({ thread: null, messages: [] });

  // The lead id gives an exact hit on the unique thread key; the email is the fallback
  // for snapshots taken before the provider's lead id was recorded.
  let thread = leadId
    ? await InboxThread.findOne({ threadKey: `${leadId}:${campaignId}` }).lean<Record<string, unknown> | null>()
    : null;
  if (!thread && email) {
    thread = await InboxThread.findOne({ campaignId, leadEmail: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") })
      .lean<Record<string, unknown> | null>();
  }
  if (!thread) return NextResponse.json({ thread: null, messages: [] });

  const messages = await InboxMessage.find({ threadKey: String(thread.threadKey || "") })
    .select("messageId time type subject body fromEmail toEmail manualReply")
    .sort({ time: 1 })
    .lean();

  return NextResponse.json({ thread, messages });
}
