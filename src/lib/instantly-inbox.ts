import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import InboxMessage from "@/lib/models/inbox-message";
import InboxThread from "@/lib/models/inbox-thread";
import { instantlyThreadIds } from "@/lib/provider-inbox";

export type IncomingReply = {
  campaignExternalId: string;
  email: string;
  subject: string;
  body: string;
  time: Date;
  sender: string;
  providerMessageId: string;
  firstName?: string;
  lastName?: string;
  company?: string;
  title?: string;
  phone?: string;
  campaignNameFallback?: string;
};

type SnapshotLead = { email?: string; firstName?: string; lastName?: string; company?: string; title?: string };

export function previewText(html: string, max = 240): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

async function enrichFromSnapshot(localId: string, email: string): Promise<SnapshotLead | null> {
  if (!localId || !email) return null;
  const snap = await CampaignSnapshot.findOne({ localId }).select("leadSample")
    .lean<{ leadSample?: SnapshotLead[] } | null>();
  const want = email.toLowerCase();
  return (snap?.leadSample || []).find((l) => String(l.email || "").toLowerCase() === want) || null;
}

export async function findInstantlyCampaign(campaignExternalId: string) {
  await connectDB();
  return ClientCampaign.findOne({ providerExternalId: campaignExternalId, activeProvider: "instantly" })
    .select("id name projectId clientName status")
    .lean<{ id: string; name?: string; projectId?: string; clientName?: string; status?: string } | null>();
}

export async function ingestInstantlyReply(r: IncomingReply): Promise<{ threadKey: string; created: boolean }> {
  await connectDB();
  const email = r.email.toLowerCase().trim();
  const campaign = await findInstantlyCampaign(r.campaignExternalId);
  const { leadId, campaignId, threadKey } = instantlyThreadIds(r.campaignExternalId, email);
  const messageId = `instantly:${r.providerMessageId || `${threadKey}:${r.time.getTime()}`}`;

  const existed = await InboxMessage.exists({ messageId });
  const known = await enrichFromSnapshot(campaign?.id || "", email).catch(() => null);

  await InboxMessage.updateOne(
    { messageId },
    {
      $set: {
        messageId, threadKey, leadId, campaignId,
        time: r.time, type: "REPLY", subject: r.subject, body: r.body,
        fromEmail: email, toEmail: r.sender,
        provider: "instantly",
        providerCampaignId: r.campaignExternalId,
        syncedAt: new Date(),
      },
    },
    { upsert: true },
  );

  const first = r.firstName || known?.firstName || "";
  const last = r.lastName || known?.lastName || "";
  const company = r.company || known?.company || "";
  const title = r.title || known?.title || "";

  const setFields: Record<string, unknown> = {
    threadKey, leadId, campaignId,
    provider: "instantly",
    providerCampaignId: r.campaignExternalId,
    leadEmail: email,
    replyParticipants: [email, first, last].filter(Boolean).join(" "),
    syncedAt: new Date(),
    messageHistorySyncedAt: new Date(),
  };
  if (first) setFields.leadFirstName = first;
  if (last) setFields.leadLastName = last;
  if (company) setFields.leadCompany = company;
  if (title) setFields.leadTitle = title;
  if (r.phone) setFields.leadPhone = r.phone;
  if (campaign?.name) setFields.campaignName = campaign.name;
  else if (r.campaignNameFallback) setFields.campaignName = r.campaignNameFallback;
  if (campaign?.status) setFields.campaignStatus = campaign.status;
  if (campaign?.projectId) setFields.projectId = campaign.projectId;

  const newest = await InboxMessage.find({ threadKey, type: { $regex: /reply/i } })
    .sort({ time: -1 }).limit(1)
    .lean<Array<{ time?: Date; subject?: string; body?: string }>>();
  const latest = newest[0];
  if (latest) {
    setFields.lastReplyAt = latest.time || r.time;
    setFields.lastReplyPreview = previewText(String(latest.body || ""));
    setFields.lastReplySubject = String(latest.subject || "");
  }

  const replyCount = await InboxMessage.countDocuments({ threadKey, type: { $regex: /reply/i } });
  await InboxThread.updateOne({ threadKey }, { $set: { ...setFields, replyCount } }, { upsert: true });

  return { threadKey, created: !existed };
}
