import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignsListSnapshot from "@/lib/models/campaigns-list-snapshot";
import { invalidateSmartleadCache } from "@/lib/smartlead";

export type LocalCampaignStatus = "planning" | "active" | "paused" | "completed" | "archived";

export function localStatusForAction(action: string): LocalCampaignStatus | null {
  const a = String(action || "").toLowerCase();
  if (a === "start" || a === "resume") return "active";
  if (a === "pause" || a === "paused") return "paused";
  if (a === "stop" || a === "stopped") return "archived";
  return null;
}

export function localStatusFromPlatform(raw: string): LocalCampaignStatus | null {
  const s = String(raw || "").trim().toLowerCase();
  if (["active", "started", "start", "running", "in_progress"].includes(s)) return "active";
  if (["paused", "pause"].includes(s)) return "paused";
  if (["stopped", "stop"].includes(s)) return "archived";
  if (["completed", "complete", "finished"].includes(s)) return "completed";
  if (["draft", "drafted"].includes(s)) return "planning";
  return null;
}

export async function recordLocalStatus(where: { harvinId?: string; smartleadCampaignId?: number }, status: LocalCampaignStatus): Promise<void> {
  await connectDB();
  const filter = where.harvinId ? { id: where.harvinId } : { smartleadCampaignId: Number(where.smartleadCampaignId) };
  await ClientCampaign.updateMany(filter, { $set: { status, statusUpdatedAt: new Date() } });
  await Promise.all([
    invalidateSmartleadCache("/campaigns").catch(() => 0),
    CampaignsListSnapshot.updateOne({ key: "global" }, { $set: { updatedAt: new Date(0) } }).catch(() => undefined),
  ]);
}

export async function healLocalStatuses(platform: Array<{ id: string; status: string }>, pinned: Set<string>): Promise<void> {
  const wanted = platform
    .map((p) => ({ id: Number(p.id), status: localStatusFromPlatform(p.status) }))
    .filter((p): p is { id: number; status: LocalCampaignStatus } => Number.isFinite(p.id) && !!p.status && !pinned.has(String(p.id)));
  if (!wanted.length) return;
  await connectDB();
  const rows = await ClientCampaign.find({ smartleadCampaignId: { $in: wanted.map((w) => w.id) } })
    .select("smartleadCampaignId status").lean<Array<{ smartleadCampaignId?: number; status?: string }>>();
  const byId = new Map(wanted.map((w) => [w.id, w.status]));
  const ops = rows
    .filter((r) => r.smartleadCampaignId != null && byId.get(Number(r.smartleadCampaignId)) && byId.get(Number(r.smartleadCampaignId)) !== r.status)
    .map((r) => ({ updateOne: { filter: { smartleadCampaignId: r.smartleadCampaignId }, update: { $set: { status: byId.get(Number(r.smartleadCampaignId)) } } } }));
  if (ops.length) await ClientCampaign.bulkWrite(ops).catch(() => undefined);
}
