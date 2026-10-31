export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const role = (process.env.APP_ROLE || "worker").toLowerCase();
  if (role !== "worker") return;
  const { startInboxBackgroundSync } = await import("@/lib/inbox-background-sync");
  startInboxBackgroundSync();
  await import("@/lib/scheduled-send");
  const { startCampaignBackgroundSync } = await import("@/lib/campaign-sync");
  startCampaignBackgroundSync();
  if ((process.env.EXECUTION_WORKER || "").toLowerCase() === "on") {
    const { startExecutionWorker } = await import("@/lib/execution/worker");
    startExecutionWorker();
  }
  const { startInstantlyBackgroundSync } = await import("@/lib/provider-campaign-sync");
  startInstantlyBackgroundSync();
  const { startAutodialEngine } = await import("@/lib/autodial");
  startAutodialEngine();
  const { startBuildWorker } = await import("@/lib/enterprise/build-runner");
  startBuildWorker();
  const { startContactIndexer } = await import("@/lib/enterprise/contact-index");
  startContactIndexer();
  const { startSignalMonitor } = await import("@/lib/enterprise/signal-reveal");
  startSignalMonitor();
}
