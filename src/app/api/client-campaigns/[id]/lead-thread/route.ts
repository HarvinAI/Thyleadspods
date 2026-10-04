import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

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
