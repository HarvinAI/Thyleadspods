export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Background workers (Smartlead sync, scheduled-send processor) must run on
  // EXACTLY ONE instance. In a horizontally-scaled deployment, only the worker
  // role starts them; web instances stay stateless and never poll Smartlead in
  // the background. Default is "worker" so a single-VM setup (APP_ROLE unset)
  // keeps behaving exactly as before.
  const role = (process.env.APP_ROLE || "worker").toLowerCase();
  if (role !== "worker") return;
  const { startInboxBackgroundSync } = await import("@/lib/inbox-background-sync");
  startInboxBackgroundSync();
  await import("@/lib/scheduled-send");
  const { startCampaignBackgroundSync } = await import("@/lib/campaign-sync");
  startCampaignBackgroundSync();
  // Execution engine: drains queued provider operations and reconciles desired vs
  // actual campaign state. Worker-only, same as the syncs above.
  const { startExecutionWorker } = await import("@/lib/execution/worker");
  startExecutionWorker();
  // The autodial loop: places a call, waits for it to land, waits the gap, dials on.
  // Worker-only for the same reason as the rest — a dial loop outlives any request.
  const { startAutodialEngine } = await import("@/lib/autodial");
  startAutodialEngine();
}
