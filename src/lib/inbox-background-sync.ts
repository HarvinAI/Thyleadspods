import { connectDB } from "@/lib/mongodb";
import InboxThread from "@/lib/models/inbox-thread";
import InboxSyncState from "@/lib/models/inbox-sync-state";
import { syncMasterInbox, syncThreadMessages } from "@/lib/inbox-sync";
import { getSmartleadCooldownRemainingMs } from "@/lib/smartlead";

let started = false;
let refreshing = false;
let discovering = false;

const ACTIVE_REFRESH_MS = Math.max(60_000, Number(process.env.INBOX_ACTIVE_REFRESH_MS) || 120_000);
const ACTIVE_WINDOW_DAYS = Number(process.env.INBOX_ACTIVE_WINDOW_DAYS) || 14;
const ACTIVE_BATCH = Math.max(1, Number(process.env.INBOX_ACTIVE_BATCH) || 8);
const ACTIVE_CONCURRENCY = Math.max(1, Number(process.env.INBOX_ACTIVE_CONCURRENCY) || 2);

const BG_DISCOVERY = process.env.INBOX_BG_DISCOVERY === "true";
const DISCOVER_MS = Math.max(900_000, Number(process.env.INBOX_DISCOVER_MS) || 3_600_000);

function rateLimited(): boolean {
  try {
    return getSmartleadCooldownRemainingMs() > 0;
  } catch {
    return false;
  }
}

async function refreshActiveThreads(): Promise<void> {
  if (refreshing || rateLimited()) return;
  refreshing = true;
  try {
    await connectDB();
    const cutoff = new Date(Date.now() - ACTIVE_WINDOW_DAYS * 86_400_000);
    const batch = await InboxThread.find({ lastReplyAt: { $gte: cutoff } })
      .sort({ messageHistorySyncedAt: 1 })
      .limit(ACTIVE_BATCH)
      .select("leadId campaignId")
      .lean<{ leadId: number; campaignId: number }[]>();
    if (batch.length === 0) return;

    let cursor = 0;
    const workers = Array.from({ length: Math.min(ACTIVE_CONCURRENCY, batch.length) }, async () => {
      while (cursor < batch.length) {
        if (rateLimited()) return;
        const item = batch[cursor++];
        if (!item) continue;
        const { leadId, campaignId } = item;
        if (!Number.isFinite(leadId) || !Number.isFinite(campaignId)) continue;
        try {
          await syncThreadMessages(Number(leadId), Number(campaignId), { force: true });
        } catch {
          continue;
        }
      }
    });
    await Promise.all(workers);

    await InboxSyncState.updateOne(
      { key: "global" },
      { $set: { lastSyncedAt: new Date() } },
      { upsert: true },
    );
  } catch (e) {
    console.warn("[inbox-bg] active refresh failed:", e instanceof Error ? e.message : e);
  } finally {
    refreshing = false;
  }
}

async function discoverNewThreads(): Promise<void> {
  if (discovering || rateLimited()) return;
  discovering = true;
  try {
    await syncMasterInbox();
  } catch (e) {
    console.warn("[inbox-bg] discovery failed:", e instanceof Error ? e.message : e);
  } finally {
    discovering = false;
  }
}

export function startInboxBackgroundSync(): void {
  if (started) return;
  if (process.env.INBOX_SYNC_ENABLED !== "true") {
    console.log("[inbox-bg] disabled (set INBOX_SYNC_ENABLED=true to enable background sync)");
    return;
  }
  started = true;
  console.log(`[inbox-bg] webhook-first mode — webhook is the primary path; light active-refresh backstop every ${Math.round(ACTIVE_REFRESH_MS / 1000)}s (batch ${ACTIVE_BATCH}, skips while rate-limited); auto-discovery ${BG_DISCOVERY ? `every ${Math.round(DISCOVER_MS / 1000)}s` : "OFF (manual Sync only)"}`);

  setTimeout(() => {
    void refreshActiveThreads();
    setInterval(() => { void refreshActiveThreads(); }, ACTIVE_REFRESH_MS);
  }, 20_000);

  if (BG_DISCOVERY) {
    setInterval(() => { void discoverNewThreads(); }, DISCOVER_MS);
  }
}
