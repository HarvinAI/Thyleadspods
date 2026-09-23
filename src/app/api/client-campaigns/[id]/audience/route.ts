import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { externalRefOf } from "@/lib/provider-campaign-sync";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import InboxThread from "@/lib/models/inbox-thread";
import { isDemoCampaignLocalId, demoCampaignAudience } from "@/lib/demo-data";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

type LeadActivity = { step: number; sentAt: string; subject: string; body?: string; opened: boolean; replied: boolean };
type Lead = { leadId?: string; email: string; firstName: string; lastName: string; company: string; title: string; status: string; lastRepliedAt: string | null; repliedCount: number; replied?: boolean; domain: string; sentCount?: number; lastSeqSent?: number; opened?: boolean; lastMessage?: string; activities?: LeadActivity[]; replySubject?: string; replyPreview?: string; replyCategory?: string };

/**
 * Fill in the job title the provider never had.
 *
 * A lead's title reaches Smartlead only if it was mapped at push time, so a campaign
 * built before that mapping existed shows a company with no role against it — which is
 * the half of the identity that tells you whether the lead was worth contacting. Harvin
 * imported the title itself during data building, so the answer is already in our own
 * store; it just was not the one being read.
 *
 * Read-side rather than at sync: it corrects every campaign already in the snapshot
 * instead of only the ones that happen to sync again, and it is a single indexed lookup
 * bounded by the leads on screen. The provider's value still wins when it has one.
 */
async function fillTitles(projectId: string, leads: Lead[]): Promise<void> {
  const missing = leads.filter((l) => !l.title && l.email);
  if (!projectId || missing.length === 0) return;
  const emails = Array.from(new Set(missing.map((l) => l.email.toLowerCase())));
  const links = await AccountLeadLink.find({ projectId, email: { $in: emails } })
    .select("email title")
    .lean<Array<{ email?: string; title?: string }>>()
    .catch(() => []);
  if (!links.length) return;
  const byEmail = new Map<string, string>();
  for (const l of links) {
    const e = (l.email || "").toLowerCase();
    if (e && l.title && !byEmail.has(e)) byEmail.set(e, l.title);
  }
  for (const l of missing) {
    const t = byEmail.get(l.email.toLowerCase());
    if (t) l.title = t;
  }
}

/**
 * Mark the leads that have actually replied, from the inbox rather than the snapshot.
 *
 * Replies arrive by webhook the moment they land, while the campaign snapshot is a
 * periodic sync — so between the two, the inbox is the one that knows. Taking the reply
 * state from there means a lead who answered a minute ago reads as replied here too,
 * and the panel has the subject and preview without a second round trip.
 */
async function markReplies(campaignId: number, leads: Lead[]): Promise<void> {
  if (!campaignId || leads.length === 0) return;
  const threads = await InboxThread.find({ campaignId, replyCount: { $gt: 0 } })
    .select("leadId leadEmail replyCount lastReplyAt lastReplySubject lastReplyPreview category")
    .lean<Array<{ leadId?: number; leadEmail?: string; replyCount?: number; lastReplyAt?: Date | null; lastReplySubject?: string; lastReplyPreview?: string; category?: string }>>()
    .catch(() => []);
  if (!threads.length) return;
  const byEmail = new Map<string, (typeof threads)[number]>();
  for (const t of threads) {
    const e = (t.leadEmail || "").toLowerCase();
    if (e) byEmail.set(e, t);
  }
  for (const l of leads) {
    const t = byEmail.get((l.email || "").toLowerCase());
    if (!t) continue;
    l.replied = true;
    l.repliedCount = Math.max(Number(l.repliedCount) || 0, Number(t.replyCount) || 1);
    if (t.lastReplyAt) l.lastRepliedAt = new Date(t.lastReplyAt).toISOString();
    if (!l.leadId && t.leadId) l.leadId = String(t.leadId);
    l.replySubject = t.lastReplySubject || "";
    l.replyPreview = t.lastReplyPreview || "";
    l.replyCategory = t.category || "";
  }
}

// DB-only: campaign leads (from the snapshot) + the accounts they cover + each
// account's buyer signals (from ProjectAccount). No Smartlead on the request path.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (isDemoCampaignLocalId(id)) return NextResponse.json(demoCampaignAudience(id));
  await connectDB();
  const snap = await CampaignSnapshot.findOne({ localId: id }).select("projectId smartleadCampaignId leadSample totalLeads coverageDomains syncedAt sequences emailAccounts").lean<{ projectId?: string; smartleadCampaignId?: number; leadSample?: Lead[]; totalLeads?: number; coverageDomains?: string[]; syncedAt?: Date; sequences?: unknown[]; emailAccounts?: unknown[] } | null>();

  if (!snap?.syncedAt) {
    const campaign = await ClientCampaign.findOne({ id }).select("smartleadCampaignId projectId").lean<{ smartleadCampaignId?: number | null; projectId?: string } | null>();
    if (!externalRefOf(campaign)) return NextResponse.json({ configured: false, totalLeads: 0, leads: [], accounts: [], coverage: { accountsInCampaign: 0, accountsMatched: 0, accountsWithSignals: 0, leadsTotal: 0 } });
    await CampaignSnapshot.updateOne({ localId: id }, { $set: { requestedAt: new Date(), ...(campaign?.smartleadCampaignId ? { smartleadCampaignId: campaign.smartleadCampaignId } : {}), projectId: campaign?.projectId || "" } }, { upsert: true }).catch(() => undefined);
    return NextResponse.json({ configured: true, syncing: true, totalLeads: 0, leads: [], accounts: [], coverage: { accountsInCampaign: 0, accountsMatched: 0, accountsWithSignals: 0, leadsTotal: 0 } });
  }

  const projectId = snap.projectId || "";
  const leads = snap.leadSample || [];
  const domainList = snap.coverageDomains || [];
  const [accounts] = await Promise.all([
    (projectId && domainList.length)
      ? ProjectAccount.find({ projectId, domain: { $in: domainList } }).select("domain company signals signalScore leadCount tags").sort({ signalScore: -1 }).lean()
      : Promise.resolve([]),
    fillTitles(projectId, leads),
    markReplies(Number(snap.smartleadCampaignId) || 0, leads),
  ]);
  const withSignals = accounts.filter((a) => (a.signalScore || 0) > 0).length;

  return NextResponse.json({
    configured: true,
    syncing: false,
    smartleadCampaignId: Number(snap.smartleadCampaignId) || 0,
    totalLeads: snap.totalLeads || leads.length,
    leadsShown: leads.length,
    sequenceSteps: Array.isArray(snap.sequences) ? snap.sequences.length : 0,
    sequences: Array.isArray(snap.sequences) ? snap.sequences : [],
    emailAccounts: Array.isArray(snap.emailAccounts) ? snap.emailAccounts : [],
    leads,
    accounts,
    coverage: { accountsInCampaign: domainList.length, accountsMatched: accounts.length, accountsWithSignals: withSignals, leadsTotal: snap.totalLeads || leads.length },
  });
}
