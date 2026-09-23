import { connectDB } from "@/lib/mongodb";
import ExecutionBinding from "@/lib/models/execution-binding";
import ExecutionAudit from "@/lib/models/execution-audit";
import { getEmailProvider } from "./provider";
import { enqueue } from "./queue";
import type { DesiredStatus, ProviderId } from "./types";

// Webhooks and job results make things fast; reconciliation is what makes them CORRECT.
// It answers "what should be happening vs what is actually happening" on a schedule,
// instead of waiting for a customer to notice.

const OP_FOR: Record<string, "startCampaign" | "pauseCampaign" | "stopCampaign"> = {
  running: "startCampaign", paused: "pauseCampaign", stopped: "stopCampaign",
};

export type DriftRow = {
  harvinId: string;
  projectId: string;
  provider: string;
  externalId: string;
  desiredStatus: string;
  providerStatus: string;
  syncStatus: string;
  action: "requeued" | "in-sync" | "unbound" | "unreadable";
};

export async function reconcileCampaigns(opts: { limit?: number; apply?: boolean } = {}): Promise<{
  checked: number; drifted: number; requeued: number; rows: DriftRow[];
}> {
  await connectDB();
  const limit = opts.limit ?? 200;
  const apply = opts.apply !== false;

  const bindings = await ExecutionBinding.find({ kind: "campaign" })
    .sort({ updatedAt: -1 }).limit(limit)
    .lean<Array<{ harvinId: string; projectId?: string; provider: string; externalId?: string; desiredStatus?: string; providerStatus?: string; syncStatus?: string }>>();

  const rows: DriftRow[] = [];
  let drifted = 0, requeued = 0;

  for (const b of bindings) {
    const desired = (b.desiredStatus || "draft") as DesiredStatus;
    if (!b.externalId) {
      rows.push({ harvinId: b.harvinId, projectId: b.projectId || "", provider: b.provider, externalId: "", desiredStatus: desired, providerStatus: "unknown", syncStatus: b.syncStatus || "pending", action: "unbound" });
      continue;
    }
    // Draft campaigns have nothing to enforce yet.
    if (!OP_FOR[desired]) continue;

    let observed = "unknown";
    try {
      const r = await getEmailProvider(b.provider as ProviderId).getCampaignStatus(b.externalId);
      observed = r.ok ? String(r.data?.status || "unknown") : "unknown";
    } catch { observed = "unknown"; }

    if (observed === "unknown") {
      rows.push({ harvinId: b.harvinId, projectId: b.projectId || "", provider: b.provider, externalId: b.externalId, desiredStatus: desired, providerStatus: observed, syncStatus: b.syncStatus || "pending", action: "unreadable" });
      continue;
    }

    const inSync = observed === desired;
    await ExecutionBinding.updateOne(
      { kind: "campaign", harvinId: b.harvinId, provider: b.provider },
      { $set: { providerStatus: observed, lastVerifiedAt: new Date(), syncStatus: inSync ? "synced" : "drifted" } },
    ).catch(() => undefined);

    if (inSync) {
      rows.push({ harvinId: b.harvinId, projectId: b.projectId || "", provider: b.provider, externalId: b.externalId, desiredStatus: desired, providerStatus: observed, syncStatus: "synced", action: "in-sync" });
      continue;
    }

    drifted++;
    if (apply) {
      await enqueue({
        operation: OP_FOR[desired], provider: b.provider as ProviderId, harvinId: b.harvinId,
        externalId: b.externalId, projectId: b.projectId, requestedBy: "system:reconciler",
        payload: { desiredStatus: desired },
        nonce: `reconcile:${Math.floor(Date.now() / 300_000)}`,
      });
      requeued++;
      await ExecutionAudit.create({
        harvinId: b.harvinId, projectId: b.projectId || "", actorEmail: "system:reconciler",
        action: OP_FOR[desired], provider: b.provider, externalId: b.externalId,
        previousState: observed, requestedState: desired, observedState: observed, outcome: "retried",
      }).catch(() => undefined);
    }
    rows.push({ harvinId: b.harvinId, projectId: b.projectId || "", provider: b.provider, externalId: b.externalId, desiredStatus: desired, providerStatus: observed, syncStatus: "drifted", action: apply ? "requeued" : "in-sync" });
  }

  return { checked: bindings.length, drifted, requeued, rows };
}
