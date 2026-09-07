import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientCampaign from "@/lib/models/client-campaign";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchCampaign, fetchCampaignAnalytics, invalidateSmartleadCache, updateCampaignStatus, type SmartleadCampaignAction } from "@/lib/smartlead";
import { syncCampaignSnapshot } from "@/lib/campaign-sync";
import { canActorWriteCampaign } from "@/lib/campaign-access";

type LocalCampaignStatus = "planning" | "active" | "paused" | "completed" | "archived";

function mapSmartleadStatusToLocal(raw: string): LocalCampaignStatus | null {
  const s = (raw || "").trim().toLowerCase();
  if (!s) return null;
  if (["active", "started", "start", "running", "in_progress"].includes(s)) return "active";
  if (["paused", "pause"].includes(s)) return "paused";
  if (["stopped", "stop"].includes(s)) return "archived";
  if (["completed", "complete", "finished"].includes(s)) return "completed";
  if (["draft", "drafted"].includes(s)) return "planning";
  return null;
}

function mapActionToLocal(action: SmartleadCampaignAction): LocalCampaignStatus {
  if (action === "START") return "active";
  if (action === "PAUSED") return "paused";
  return "archived";
}

async function writeLocalStatus(smartleadCampaignId: string, mapped: LocalCampaignStatus): Promise<number> {
  const numericId = Number(smartleadCampaignId);
  if (!Number.isFinite(numericId)) return 0;
  await connectDB();
  try {
    const res = await ClientCampaign.updateMany(
      { smartleadCampaignId: numericId },
      { $set: { status: mapped, statusUpdatedAt: new Date() } },
    );
    return res.modifiedCount || 0;
  } catch (e) {
    console.error("[campaign-status] writeLocalStatus failed", e);
    return 0;
  }
}

async function syncLocalCampaignStatus(smartleadCampaignId: string, smartleadStatus: string): Promise<void> {
  const mapped = mapSmartleadStatusToLocal(smartleadStatus);
  if (!mapped) return;
  await writeLocalStatus(smartleadCampaignId, mapped);
}

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const ALLOWED: SmartleadCampaignAction[] = ["START", "PAUSED", "STOPPED"];

async function readLiveStatus(campaignId: string): Promise<{ status: string; updatedAt: string | null }> {
  const [campaign, analytics] = await Promise.all([
    fetchCampaign(campaignId).catch(() => null),
    fetchCampaignAnalytics(campaignId).catch(() => null),
  ]);
  const fromAnalytics = ((analytics?.campaign_status || "") as string).trim();
  const fromCampaign = ((campaign?.status || "") as string).trim();
  return {
    status: fromAnalytics || fromCampaign,
    updatedAt: campaign?.updated_at || null,
  };
}

async function readLocalStatus(smartleadCampaignId: string): Promise<{ localStatus: LocalCampaignStatus | null; updatedAt: string | null }> {
  const numericId = Number(smartleadCampaignId);
  if (!Number.isFinite(numericId)) return { localStatus: null, updatedAt: null };
  await connectDB();
  const doc = await ClientCampaign.findOne({ smartleadCampaignId: numericId })
    .select("status updatedAt")
    .lean<{ status?: string; updatedAt?: Date | string }>();
  if (!doc) return { localStatus: null, updatedAt: null };
  const status = (doc.status || "") as LocalCampaignStatus;
  const valid: LocalCampaignStatus[] = ["planning", "active", "paused", "completed", "archived"];
  return {
    localStatus: valid.includes(status) ? status : null,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
  };
}

function statusFromLocal(local: LocalCampaignStatus): string {
  if (local === "active") return "ACTIVE";
  if (local === "paused") return "PAUSED";
  if (local === "archived") return "STOPPED";
  if (local === "completed") return "COMPLETED";
  return "DRAFTED";
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const wantFresh = req.nextUrl.searchParams.get("fresh") === "1";
  try {
    if (!wantFresh) {
      const localOnly = await readLocalStatus(id);
      if (localOnly.localStatus) {
        return NextResponse.json({
          ok: true,
          localStatus: localOnly.localStatus,
          status: statusFromLocal(localOnly.localStatus),
          updatedAt: localOnly.updatedAt,
          source: "local",
        });
      }
    }
    await invalidateSmartleadCache(`/campaigns/${id}`).catch(() => undefined);
    const live = await readLiveStatus(id);
    const liveMapped = mapSmartleadStatusToLocal(live.status);
    if (wantFresh && liveMapped) {
      await writeLocalStatus(id, liveMapped);
    }
    return NextResponse.json({ ok: true, ...live, localStatus: liveMapped || null, source: "smartlead" });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = (body.actor as string) || "";
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const status = String(body.status || "").toUpperCase() as SmartleadCampaignAction;
  if (!ALLOWED.includes(status)) {
    return NextResponse.json({ error: `status must be one of ${ALLOWED.join(", ")}` }, { status: 400 });
  }
  try {
    await updateCampaignStatus(id, status);
    const mappedLocal = mapActionToLocal(status);
    const modifiedCount = await writeLocalStatus(id, mappedLocal);
    // Both the per-campaign entries AND the campaign LIST have to go: the cards read
    // their status from the list (`/campaigns`, 2-min TTL), so clearing only
    // `/campaigns/{id}` left the badge showing the old status for up to two minutes.
    await Promise.all([
      invalidateSmartleadCache(`/campaigns/${id}`).catch(() => undefined),
      invalidateSmartleadCache("/campaigns").catch(() => undefined),
    ]);
    // On start/pause, refresh the snapshot so Campaign Intelligence shows analytics
    // and lead counts (sent / to-send) instead of an empty screen.
    try {
      const cc = await ClientCampaign.findOne({ smartleadCampaignId: Number(id) }).select("id projectId").lean<{ id?: string; projectId?: string } | null>();
      if (cc?.id) void syncCampaignSnapshot({ id: cc.id, smartleadCampaignId: Number(id), projectId: cc.projectId || "" }).catch(() => undefined);
    } catch { /* best-effort */ }
    // Deliberately NOT reading the status back from Smartlead here. We already know what
    // we set, the read costs another rate-limited round trip, and their API can still
    // report the previous value for a moment — which is what made this feel slow.
    return NextResponse.json({
      ok: true,
      requested: status,
      localStatus: mappedLocal,
      localModified: modifiedCount,
      status: statusFromLocal(mappedLocal),
      updatedAt: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
  }
}
