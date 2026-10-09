import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ExecutionBinding from "@/lib/models/execution-binding";
import ClientCampaign from "@/lib/models/client-campaign";
import { emailEngine } from "@/lib/execution";
import { canOperate } from "@/lib/execution/access";
import { localStatusForAction, recordLocalStatus } from "@/lib/campaign-status-local";

export const dynamic = "force-dynamic";

const ACTIONS = { start: "startCampaign", pause: "pauseCampaign", stop: "stopCampaign" } as const;
type ActionKey = keyof typeof ACTIONS;

export async function POST(req: NextRequest, { params }: { params: Promise<{ harvinId: string }> }) {
  const { harvinId } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const action = String(body.action || "").toLowerCase() as ActionKey;

  if (!(await canOperate(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!ACTIONS[action]) return NextResponse.json({ error: `action must be one of ${Object.keys(ACTIONS).join(", ")}` }, { status: 400 });

  await connectDB();
  const campaign = await ClientCampaign.findOne({ id: harvinId })
    .select("id projectId smartleadCampaignId").lean<{ id: string; projectId?: string; smartleadCampaignId?: number } | null>();

  if (campaign?.smartleadCampaignId) {
    const bound = await ExecutionBinding.exists({ kind: "campaign", harvinId, provider: "smartlead" });
    if (!bound) {
      await emailEngine.bind({ harvinId, provider: "smartlead", externalId: String(campaign.smartleadCampaignId), projectId: campaign.projectId, actor });
    }
  }

  const ctx = { harvinId, projectId: campaign?.projectId, actor };
  const res = action === "start" ? await emailEngine.startCampaign(ctx)
    : action === "pause" ? await emailEngine.pauseCampaign(ctx)
    : await emailEngine.stopCampaign(ctx);

  const localStatus = res.ok ? localStatusForAction(action) : null;
  if (localStatus) await recordLocalStatus({ harvinId }, localStatus).catch(() => undefined);
  return NextResponse.json({ ...res, harvinId, accepted: true, localStatus });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ harvinId: string }> }) {
  const { harvinId } = await params;
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await canOperate(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const b = await ExecutionBinding.findOne({ kind: "campaign", harvinId })
    .lean<{ provider?: string; externalId?: string; desiredStatus?: string; providerStatus?: string; syncStatus?: string; lastError?: string; lastVerifiedAt?: Date } | null>();
  if (!b) return NextResponse.json({ harvinId, bound: false });
  return NextResponse.json({
    harvinId, bound: true, provider: b.provider, externalId: b.externalId,
    desiredStatus: b.desiredStatus, providerStatus: b.providerStatus,
    syncStatus: b.syncStatus, lastError: b.lastError || "", lastVerifiedAt: b.lastVerifiedAt || null,
  });
}
