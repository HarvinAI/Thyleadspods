import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ExecutionJob from "@/lib/models/execution-job";
import ExecutionBinding from "@/lib/models/execution-binding";
import ExecutionAudit from "@/lib/models/execution-audit";
import ClientCampaign from "@/lib/models/client-campaign";
import { getEmailProvider, listEmailProviders } from "@/lib/execution";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Everything the ops team needs to see that a provider is misbehaving BEFORE a customer
// tells them. Health, queue depth, failures, and every campaign whose reality has
// drifted from what Harvin was told to do.
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [queued, running, verifying, dead, succeeded24h, failed24h, bindings, mirrored, drift, recentAudit] = await Promise.all([
    ExecutionJob.countDocuments({ status: "queued" }),
    ExecutionJob.countDocuments({ status: "running" }),
    ExecutionJob.countDocuments({ status: "verifying" }),
    ExecutionJob.countDocuments({ status: "dead" }),
    ExecutionJob.countDocuments({ status: "succeeded", updatedAt: { $gte: since } }),
    ExecutionJob.countDocuments({ status: "dead", updatedAt: { $gte: since } }),
    ExecutionBinding.countDocuments({ kind: "campaign" }),
    // Bound, but nobody has ever asked it to start, pause or stop: Harvin mirrors it
    // rather than driving it. Counted so the page can say so instead of either
    // crying drift or staying silent about 200 campaigns.
    ExecutionBinding.countDocuments({ kind: "campaign", lastDesiredAt: null }),
    // A binding nobody has commanded is not out of sync — it is simply mirrored.
    // Listing every "pending" binding reported the whole estate as a sync issue
    // ("Harvin wants draft · provider says unknown") when nothing had ever been
    // asked of it: the reconciler skips drafts, so those rows could never resolve.
    // An issue needs an intent to compare against, or a failure to report.
    ExecutionBinding.find({
      kind: "campaign",
      $or: [
        { syncStatus: { $in: ["drifted", "failed"] } },
        { syncStatus: "pending", lastDesiredAt: { $ne: null } },
      ],
    })
      .sort({ updatedAt: -1 }).limit(50)
      .lean<Array<{ harvinId: string; projectId?: string; provider: string; externalId?: string; desiredStatus?: string; providerStatus?: string; syncStatus?: string; lastError?: string; lastVerifiedAt?: Date }>>(),
    // Execution audit, not every audit row ever written. More than half of the most
    // recent entries were workspace and company bookkeeping — `enterWorkspace`,
    // `deleteCompany` — from a feature that no longer exists, carrying an `ent_` id no
    // campaign lookup can name. They pushed the actual provider actions off the page.
    ExecutionAudit.find({ $or: [{ harvinId: /^cmp_/ }, { provider: { $in: listEmailProviders() } }] })
      .sort({ at: -1 }).limit(40)
      .lean<Array<{ harvinId: string; actorEmail?: string; action: string; provider?: string; externalId?: string; requestedState?: string; observedState?: string; outcome: string; attempt?: number; error?: string; at: Date }>>(),
  ]);

  const providers = await Promise.all(listEmailProviders().map(async (id) => {
    const started = Date.now();
    try {
      const h = await getEmailProvider(id).health();
      return { id, ok: h.ok, latencyMs: h.data?.latencyMs ?? Date.now() - started, error: h.error || "" };
    } catch (e) {
      return { id, ok: false, latencyMs: Date.now() - started, error: e instanceof Error ? e.message : "unreachable" };
    }
  }));

  const deadJobs = await ExecutionJob.find({ status: "dead" }).sort({ updatedAt: -1 }).limit(20)
    .lean<Array<{ _id: unknown; operation: string; provider: string; harvinId: string; attempts: number; lastError?: string; updatedAt?: Date }>>();

  // Every row on this page is a campaign, and nobody recognises a campaign by
  // "cmp_fe90b17a-3bb8-48f1-9f7a-ff88e6b6d898". The id stays — it is what the API and
  // the provider are keyed on — but the name is what the page should lead with.
  const ids = Array.from(new Set([
    ...drift.map((d) => d.harvinId),
    ...deadJobs.map((j) => j.harvinId),
    ...recentAudit.map((a) => a.harvinId),
  ].filter(Boolean)));
  const named = ids.length
    ? await ClientCampaign.find({ id: { $in: ids } }).select("id name clientName status")
        .lean<Array<{ id: string; name?: string; clientName?: string; status?: string }>>()
    : [];
  const byHarvinId = new Map(named.map((c) => [c.id, c]));
  const nameOf = (harvinId: string) => byHarvinId.get(harvinId)?.name || "";
  const clientOf = (harvinId: string) => byHarvinId.get(harvinId)?.clientName || "";

  return NextResponse.json({
    providers,
    queue: { queued, running, verifying, dead, succeeded24h, failed24h },
    campaigns: { bound: bindings, outOfSync: drift.length, mirrored },
    drift: drift.map((d) => ({
      harvinId: d.harvinId, name: nameOf(d.harvinId), clientName: clientOf(d.harvinId),
      projectId: d.projectId || "", provider: d.provider, externalId: d.externalId || "",
      desired: d.desiredStatus || "", actual: d.providerStatus || "unknown",
      // What Harvin last read back from the provider for this campaign. Shown when the
      // binding itself has never been verified, so the row says something true rather
      // than "unknown" about a campaign we sync every ten minutes.
      lastKnown: byHarvinId.get(d.harvinId)?.status || "",
      sync: d.syncStatus || "pending", error: d.lastError || "",
      lastVerifiedAt: d.lastVerifiedAt || null,
    })),
    deadJobs: deadJobs.map((j) => ({
      id: String(j._id), operation: j.operation, provider: j.provider,
      harvinId: j.harvinId, name: nameOf(j.harvinId), clientName: clientOf(j.harvinId),
      attempts: j.attempts, error: j.lastError || "", at: j.updatedAt || null,
    })),
    audit: recentAudit.map((a) => ({
      ...a,
      name: nameOf(a.harvinId),
      clientName: clientOf(a.harvinId),
      // A campaign can be deleted after the fact; the audit row outlives it on purpose.
      // Saying so beats printing a bare id and leaving the reader to guess.
      deleted: /^cmp_/.test(a.harvinId) && !byHarvinId.has(a.harvinId),
    })),
    generatedAt: new Date().toISOString(),
  });
}
