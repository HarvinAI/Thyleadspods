import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ExecutionJob from "@/lib/models/execution-job";
import ExecutionBinding from "@/lib/models/execution-binding";
import ExecutionAudit from "@/lib/models/execution-audit";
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

  const [queued, running, verifying, dead, succeeded24h, failed24h, bindings, drift, recentAudit] = await Promise.all([
    ExecutionJob.countDocuments({ status: "queued" }),
    ExecutionJob.countDocuments({ status: "running" }),
    ExecutionJob.countDocuments({ status: "verifying" }),
    ExecutionJob.countDocuments({ status: "dead" }),
    ExecutionJob.countDocuments({ status: "succeeded", updatedAt: { $gte: since } }),
    ExecutionJob.countDocuments({ status: "dead", updatedAt: { $gte: since } }),
    ExecutionBinding.countDocuments({ kind: "campaign" }),
    ExecutionBinding.find({ kind: "campaign", syncStatus: { $in: ["drifted", "failed", "pending"] } })
      .sort({ updatedAt: -1 }).limit(50)
      .lean<Array<{ harvinId: string; projectId?: string; provider: string; externalId?: string; desiredStatus?: string; providerStatus?: string; syncStatus?: string; lastError?: string; lastVerifiedAt?: Date }>>(),
    ExecutionAudit.find({}).sort({ at: -1 }).limit(40)
      .lean<Array<{ harvinId: string; actorEmail?: string; action: string; provider?: string; requestedState?: string; observedState?: string; outcome: string; attempt?: number; error?: string; at: Date }>>(),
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

  return NextResponse.json({
    providers,
    queue: { queued, running, verifying, dead, succeeded24h, failed24h },
    campaigns: { bound: bindings, outOfSync: drift.length },
    drift: drift.map((d) => ({
      harvinId: d.harvinId, projectId: d.projectId || "", provider: d.provider, externalId: d.externalId || "",
      desired: d.desiredStatus || "", actual: d.providerStatus || "unknown",
      sync: d.syncStatus || "pending", error: d.lastError || "",
      lastVerifiedAt: d.lastVerifiedAt || null,
    })),
    deadJobs: deadJobs.map((j) => ({
      id: String(j._id), operation: j.operation, provider: j.provider,
      harvinId: j.harvinId, attempts: j.attempts, error: j.lastError || "", at: j.updatedAt || null,
    })),
    audit: recentAudit,
    generatedAt: new Date().toISOString(),
  });
}
