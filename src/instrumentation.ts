export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const role = (process.env.APP_ROLE || "worker").toLowerCase();
  if (role === "web") {
    const { BASE_PATH } = await import("@/lib/base-path");
    const prime = () => { fetch(`http://127.0.0.1:${process.env.PORT || 3000}${BASE_PATH}/api/data-building?view=warm`, { cache: "no-store" }).catch(() => undefined); };
    setTimeout(() => { for (let i = 0; i < 3; i++) prime(); }, 15_000).unref?.();
    return;
  }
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
  if ((process.env.BLITZ_HARVEST || "on").toLowerCase() !== "off") {
    const { startHarvestWorker } = await import("@/lib/enterprise/blitz-harvest");
    startHarvestWorker();
  }
  {
    const { startSubtrackReminders } = await import("@/lib/subtrack/reminders");
    startSubtrackReminders();
  }
  if ((process.env.PEOPLE_HARVEST || "on").toLowerCase() !== "off") {
    const { startPeopleHarvestWorker } = await import("@/lib/enterprise/people-harvest");
    startPeopleHarvestWorker();
  }
  if ((process.env.TECH_FINDER || "on").toLowerCase() !== "off") {
    const { startTechFinderWorker } = await import("@/lib/enterprise/tech-finder");
    startTechFinderWorker();
  }
  if ((process.env.CORP_LINKS || "on").toLowerCase() !== "off") {
    const { startCorpLinksWorker } = await import("@/lib/enterprise/corp-links");
    startCorpLinksWorker();
  }
  if ((process.env.WORKFORCE_FINDER || "on").toLowerCase() !== "off") {
    const { startWorkforceWorker } = await import("@/lib/enterprise/workforce-finder");
    startWorkforceWorker();
  }
  if ((process.env.WORKFORCE_SWEEP || "on").toLowerCase() !== "off") {
    const { startWorkforceSweepWorker } = await import("@/lib/enterprise/workforce-sweep");
    startWorkforceSweepWorker();
  }
  if ((process.env.DATA_CLEAN || "on").toLowerCase() !== "off") {
    const { startDataCleanWorker } = await import("@/lib/enterprise/data-clean");
    startDataCleanWorker();
  }
  if ((process.env.SOLR_SYNC || "on").toLowerCase() !== "off" && (process.env.SOLR_URL || "").trim()) {
    const { startSolrSyncWorker } = await import("@/lib/search/solr-sync");
    startSolrSyncWorker();
  }
  const { startBillingSweep } = await import("@/lib/billing/billing");
  startBillingSweep();
  const { startSignalMonitor } = await import("@/lib/enterprise/signal-reveal");
  startSignalMonitor();
  const { startCrmSync } = await import("@/lib/crm/sync");
  startCrmSync();
  const { startTelephonyWorker } = await import("@/lib/telephony/service");
  startTelephonyWorker();
}
