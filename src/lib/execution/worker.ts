import { drainJobs } from "./runner";
import { reconcileCampaigns } from "./reconcile";

// Runs only on the worker role. Two independent loops:
//   - the queue drain, which makes user intent eventually happen
//   - reconciliation, which catches drift nobody queued a job for (a status changed
//     directly in the provider, a job that died, an event we never received)
const JOB_TICK_MS = Number(process.env.EXECUTION_JOB_TICK_MS) || 10_000;
const RECONCILE_TICK_MS = Number(process.env.EXECUTION_RECONCILE_TICK_MS) || 10 * 60_000;

let started = false;

export function startExecutionWorker(): void {
  if (started) return;
  started = true;

  const jobLoop = async () => {
    try {
      const n = await drainJobs(25);
      if (n > 0) console.log(`[execution] processed ${n} job(s)`);
    } catch (e) {
      console.error("[execution] job loop error:", e instanceof Error ? e.message : e);
    } finally {
      setTimeout(jobLoop, JOB_TICK_MS);
    }
  };

  const reconcileLoop = async () => {
    try {
      const r = await reconcileCampaigns({ limit: 200, apply: true });
      if (r.drifted > 0) console.warn(`[execution] reconcile: ${r.drifted} drifted, ${r.requeued} requeued`);
    } catch (e) {
      console.error("[execution] reconcile error:", e instanceof Error ? e.message : e);
    } finally {
      setTimeout(reconcileLoop, RECONCILE_TICK_MS);
    }
  };

  // Stagger the first runs so a deploy does not fire everything at once.
  setTimeout(jobLoop, 5_000);
  setTimeout(reconcileLoop, 60_000);
  console.log(`[execution] worker started — jobs every ${JOB_TICK_MS}ms, reconcile every ${RECONCILE_TICK_MS}ms`);
}
