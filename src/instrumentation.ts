export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const role = (process.env.APP_ROLE || "worker").toLowerCase();
  if (role !== "worker") return;
  const { startInboxBackgroundSync } = await import("@/lib/inbox-background-sync");
  startInboxBackgroundSync();
  await import("@/lib/scheduled-send");
  const { startCampaignBackgroundSync } = await import("@/lib/campaign-sync");
  startCampaignBackgroundSync();
  const { startInstantlyBackgroundSync } = await import("@/lib/provider-campaign-sync");
  startInstantlyBackgroundSync();
  const { startAutodialEngine } = await import("@/lib/autodial");
  startAutodialEngine();
}
