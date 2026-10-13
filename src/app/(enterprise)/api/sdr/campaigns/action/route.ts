import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import ExecutionBinding from "@/lib/models/execution-binding";
import HeyreachLink from "@/lib/models/heyreach-link";
import SmartleadCache from "@/lib/models/smartlead-cache";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { sdrLinkedInCachePrefix } from "@/lib/enterprise/sdr-campaign-scope";
import { emailEngine } from "@/lib/execution";
import { heyreachConfigured, heyreachPauseCampaign, heyreachResumeCampaign } from "@/lib/heyreach";
import { invalidateCached } from "@/lib/server-cache";
import { invalidateRouteCache } from "@/lib/route-cache";

export const dynamic = "force-dynamic";

const ACTIONS = new Set(["pause", "resume", "archive"]);

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

async function dropLinkedInCache(email: string) {
  const prefix = sdrLinkedInCachePrefix(email);
  try {
    const rows = await SmartleadCache.find({ path: { $regex: `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` } }).select("path").lean<Array<{ path: string }>>();
    for (const r of rows) invalidateRouteCache(r.path);
    await SmartleadCache.deleteMany({ path: { $in: rows.map((r) => r.path) } });
  } catch {}
  invalidateCached("heyreach-all-campaigns");
  invalidateCached("heyreach-client-summary");
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const actor = String(body.actor || "").toLowerCase().trim();
  const me = await sdrIdentity(actor);
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const action = String(body.action || "").toLowerCase();
  if (!ACTIONS.has(action)) return NextResponse.json({ error: "action must be pause, resume or archive" }, { status: 400 });
  const channel = body.channel === "linkedin" ? "linkedin" : "email";
  await connectDB();

  if (channel === "linkedin") {
    const campaignId = Number(String(body.id || "").replace(/^li-/, ""));
    if (!Number.isFinite(campaignId)) return NextResponse.json({ error: "Unknown campaign" }, { status: 400 });
    const link = await HeyreachLink.findOne({ projectId: { $in: me.projectIds }, campaignIds: campaignId })
      .select("projectId").lean<{ projectId: string } | null>();
    if (!link) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (action === "archive") {
      await HeyreachLink.updateOne({ projectId: link.projectId }, { $addToSet: { archivedCampaignIds: campaignId }, $set: { updatedAt: new Date(), updatedBy: me.email } });
      await dropLinkedInCache(me.email);
      return NextResponse.json({ ok: true, archived: true });
    }
    if (!heyreachConfigured()) return NextResponse.json({ error: "LinkedIn is not connected" }, { status: 400 });
    const email = me.email;
    void withTimeout(action === "pause" ? heyreachPauseCampaign(campaignId) : heyreachResumeCampaign(campaignId), 30_000)
      .catch(() => undefined)
      .finally(() => { void dropLinkedInCache(email); });
    return NextResponse.json({ ok: true, accepted: true, status: action === "pause" ? "paused" : "active" });
  }

  const id = String(body.id || "");
  const campaign = await ClientCampaign.findOne({ id, projectId: { $in: me.projectIds } })
    .select("id projectId smartleadCampaignId status").lean<{ id: string; projectId: string; smartleadCampaignId?: number | null; status?: string } | null>();
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (action === "archive") {
    await ClientCampaign.updateOne({ id }, { $set: { archived: true } });
    return NextResponse.json({ ok: true, archived: true });
  }

  if (campaign.smartleadCampaignId) {
    const bound = await ExecutionBinding.exists({ kind: "campaign", harvinId: id, provider: "smartlead" });
    if (!bound) {
      await emailEngine.bind({ harvinId: id, provider: "smartlead", externalId: String(campaign.smartleadCampaignId), projectId: campaign.projectId, actor: me.email });
    }
  }
  const ctx = { harvinId: id, projectId: campaign.projectId, actor: me.email };
  const res = action === "pause" ? await emailEngine.pauseCampaign(ctx) : await emailEngine.startCampaign(ctx);
  const next = action === "pause" ? "paused" : "active";
  await ClientCampaign.updateOne({ id }, action === "pause"
    ? { $set: { status: next, statusUpdatedAt: new Date(), pausedBy: me.email } }
    : { $set: { status: next, statusUpdatedAt: new Date() }, $unset: { pausedBy: "" } });
  return NextResponse.json({ ...res, ok: true, status: next });
}
