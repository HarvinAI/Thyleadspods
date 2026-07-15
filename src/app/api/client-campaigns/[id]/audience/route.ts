import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ProjectAccount from "@/lib/models/project-account";
import { isDemoCampaignLocalId, demoCampaignAudience } from "@/lib/demo-data";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

type LeadActivity = { step: number; sentAt: string; subject: string; body?: string; opened: boolean; replied: boolean };
type Lead = { email: string; firstName: string; lastName: string; company: string; title: string; status: string; lastRepliedAt: string | null; repliedCount: number; domain: string; sentCount?: number; lastSeqSent?: number; opened?: boolean; lastMessage?: string; activities?: LeadActivity[] };

// DB-only: campaign leads (from the snapshot) + the accounts they cover + each
// account's buyer signals (from ProjectAccount). No Smartlead on the request path.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (isDemoCampaignLocalId(id)) return NextResponse.json(demoCampaignAudience(id));
  await connectDB();
  const snap = await CampaignSnapshot.findOne({ localId: id }).select("projectId leadSample totalLeads coverageDomains syncedAt sequences emailAccounts").lean<{ projectId?: string; leadSample?: Lead[]; totalLeads?: number; coverageDomains?: string[]; syncedAt?: Date; sequences?: unknown[]; emailAccounts?: unknown[] } | null>();

  if (!snap?.syncedAt) {
    const campaign = await ClientCampaign.findOne({ id }).select("smartleadCampaignId projectId").lean<{ smartleadCampaignId?: number | null; projectId?: string } | null>();
    if (!campaign?.smartleadCampaignId) return NextResponse.json({ configured: false, totalLeads: 0, leads: [], accounts: [], coverage: { accountsInCampaign: 0, accountsMatched: 0, accountsWithSignals: 0, leadsTotal: 0 } });
    await CampaignSnapshot.updateOne({ localId: id }, { $set: { requestedAt: new Date(), smartleadCampaignId: campaign.smartleadCampaignId, projectId: campaign.projectId || "" } }, { upsert: true }).catch(() => undefined);
    return NextResponse.json({ configured: true, syncing: true, totalLeads: 0, leads: [], accounts: [], coverage: { accountsInCampaign: 0, accountsMatched: 0, accountsWithSignals: 0, leadsTotal: 0 } });
  }

  const projectId = snap.projectId || "";
  const leads = snap.leadSample || [];
  const domainList = snap.coverageDomains || [];
  const accounts = (projectId && domainList.length)
    ? await ProjectAccount.find({ projectId, domain: { $in: domainList } }).select("domain company signals signalScore leadCount tags").sort({ signalScore: -1 }).lean()
    : [];
  const withSignals = accounts.filter((a) => (a.signalScore || 0) > 0).length;

  return NextResponse.json({
    configured: true,
    syncing: false,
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
