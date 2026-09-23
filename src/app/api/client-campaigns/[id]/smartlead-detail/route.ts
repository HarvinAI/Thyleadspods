import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { externalRefOf } from "@/lib/provider-campaign-sync";
import { isDemoCampaignLocalId, demoCampaignSmartleadDetail } from "@/lib/demo-data";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

// Reads ONLY the DB snapshot — never calls Smartlead. The worker keeps the
// snapshot fresh (src/lib/campaign-sync.ts), so traffic never touches Smartlead.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (isDemoCampaignLocalId(id)) return NextResponse.json(demoCampaignSmartleadDetail(id));
  await connectDB();
  const snap = await CampaignSnapshot.findOne({ localId: id }).select("analytics emailAccounts schedule syncedAt").lean<{ analytics?: unknown; emailAccounts?: unknown[]; schedule?: unknown; syncedAt?: Date } | null>();
  if (snap?.syncedAt) {
    return NextResponse.json({ configured: true, syncing: false, analytics: snap.analytics ?? null, emailAccounts: snap.emailAccounts || [], schedule: snap.schedule ?? null });
  }
  // Not synced yet — ask the worker to sync this one next, then report "syncing".
  const campaign = await ClientCampaign.findOne({ id }).select("smartleadCampaignId projectId").lean<{ smartleadCampaignId?: number | null; projectId?: string } | null>();
  const ref = externalRefOf(campaign);
  if (!ref) return NextResponse.json({ configured: false, emailAccounts: [] });
  await CampaignSnapshot.updateOne({ localId: id }, { $set: { requestedAt: new Date(), ...(campaign?.smartleadCampaignId ? { smartleadCampaignId: campaign.smartleadCampaignId } : {}), projectId: campaign?.projectId || "" } }, { upsert: true }).catch(() => undefined);
  return NextResponse.json({ configured: true, syncing: true, analytics: null, emailAccounts: [] });
}
