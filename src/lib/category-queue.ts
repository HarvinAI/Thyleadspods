import { connectDB } from "@/lib/mongodb";
import PendingCategoryUpdate from "@/lib/models/pending-category-update";
import {
  updateLeadCategory,
  isSmartleadRateLimited,
  SmartleadRateLimitedError,
} from "@/lib/smartlead";

const MAX_DRAIN_PER_RUN = 5;
const MAX_ATTEMPTS = 8;

export async function enqueueCategoryUpdate(args: {
  leadId: number;
  campaignId: number;
  categoryId: number | null;
  categoryName: string;
}): Promise<void> {
  await connectDB();
  const threadKey = `${args.leadId}:${args.campaignId}`;
  await PendingCategoryUpdate.updateOne(
    { threadKey },
    {
      $set: {
        threadKey,
        leadId: args.leadId,
        campaignId: args.campaignId,
        categoryId: args.categoryId,
        categoryName: args.categoryName,
        lastError: "",
      },
      $setOnInsert: { attempts: 0 },
    },
    { upsert: true },
  );
  console.log(`[category-queue] enqueued ${threadKey} -> ${args.categoryName || "<clear>"}`);
}

export async function pendingCategoryCount(): Promise<number> {
  await connectDB();
  return PendingCategoryUpdate.countDocuments({});
}

let draining = false;
let lastDrainAt = 0;
const DRAIN_MIN_INTERVAL_MS = 5_000;

export async function drainCategoryQueue(): Promise<{ processed: number; queued: number; skipped: boolean }> {
  if (draining) return { processed: 0, queued: 0, skipped: true };
  if (Date.now() - lastDrainAt < DRAIN_MIN_INTERVAL_MS) return { processed: 0, queued: 0, skipped: true };
  if (isSmartleadRateLimited()) return { processed: 0, queued: 0, skipped: true };

  draining = true;
  try {
    await connectDB();
    const pending = await PendingCategoryUpdate
      .find({ attempts: { $lt: MAX_ATTEMPTS } })
      .sort({ updatedAt: 1 })
      .limit(MAX_DRAIN_PER_RUN)
      .lean<{
        threadKey: string;
        leadId: number;
        campaignId: number;
        categoryId: number | null;
        categoryName: string;
        attempts: number;
      }[]>();

    if (pending.length === 0) {
      lastDrainAt = Date.now();
      return { processed: 0, queued: 0, skipped: false };
    }

    let processed = 0;
    for (const p of pending) {
      if (isSmartleadRateLimited()) break;
      try {
        await updateLeadCategory(String(p.campaignId), String(p.leadId), p.categoryId, { failFast: true });
        await PendingCategoryUpdate.deleteOne({ threadKey: p.threadKey });
        processed++;
        console.log(`[category-queue] drained ${p.threadKey} -> ${p.categoryName || "<clear>"}`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const isRate = e instanceof SmartleadRateLimitedError;
        await PendingCategoryUpdate.updateOne(
          { threadKey: p.threadKey },
          {
            $inc: { attempts: 1 },
            $set: { lastError: msg.slice(0, 240), lastAttemptAt: new Date() },
          },
        );
        console.warn(`[category-queue] drain failed ${p.threadKey}: ${msg.slice(0, 120)}${isRate ? " (rate)" : ""}`);
        if (isRate) break;
      }
    }
    lastDrainAt = Date.now();
    const queued = await PendingCategoryUpdate.countDocuments({});
    return { processed, queued, skipped: false };
  } finally {
    draining = false;
  }
}
