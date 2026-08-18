import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import ExecutionJob from "@/lib/models/execution-job";
import ExecutionAudit from "@/lib/models/execution-audit";
import type { OperationName, ProviderId } from "./types";

// Exponential backoff with a ceiling: 10s, 30s, 2m, 5m, 15m, 30m.
const BACKOFF_MS = [10_000, 30_000, 120_000, 300_000, 900_000, 1_800_000];
const LEASE_MS = 120_000;

export function backoffFor(attempt: number): number {
  return BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
}

/**
 * Deterministic key for an intent. Two identical requests collapse to one job, which is
 * what makes the whole pipeline safe to retry — "add these 400 leads" cannot run twice.
 */
export function idempotencyKeyFor(input: {
  operation: OperationName; provider: ProviderId; harvinId: string; payload?: unknown; nonce?: string;
}): string {
  const body = JSON.stringify({
    o: input.operation, p: input.provider, h: input.harvinId,
    d: input.payload ?? null, n: input.nonce ?? "",
  });
  return crypto.createHash("sha256").update(body).digest("hex").slice(0, 40);
}

export async function enqueue(input: {
  operation: OperationName;
  provider: ProviderId;
  harvinId: string;
  externalId?: string;
  projectId?: string;
  payload?: Record<string, unknown>;
  requestedBy?: string;
  channel?: string;
  /** Include when the same logical request should be able to run again later. */
  nonce?: string;
  maxAttempts?: number;
}): Promise<{ jobId: string; created: boolean; idempotencyKey: string }> {
  await connectDB();
  const idempotencyKey = idempotencyKeyFor(input);

  // Idempotency is enforced by the unique index on idempotencyKey: attempt the insert,
  // and treat a duplicate-key error as "this intent is already queued". Deliberately not
  // using findOneAndUpdate's result metadata — that option has been renamed and then
  // removed across Mongoose majors, and getting it wrong throws AFTER the write lands.
  let jobId: string;
  let created: boolean;
  try {
    const doc = await ExecutionJob.create({
      idempotencyKey,
      operation: input.operation,
      provider: input.provider,
      channel: input.channel || "email",
      harvinId: input.harvinId,
      externalId: input.externalId || "",
      projectId: input.projectId || "",
      payload: input.payload,
      requestedBy: input.requestedBy || "",
      status: "queued",
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 6,
      nextRunAt: new Date(),
    });
    jobId = String(doc._id);
    created = true;
  } catch (e) {
    const dup = (e as { code?: number })?.code === 11000;
    if (!dup) throw e;
    const existing = await ExecutionJob.findOne({ idempotencyKey }).select("_id").lean<{ _id: unknown } | null>();
    if (!existing) throw e;
    jobId = String(existing._id);
    created = false;
  }

  if (created) {
    await ExecutionAudit.create({
      harvinId: input.harvinId,
      projectId: input.projectId || "",
      jobId,
      actorEmail: input.requestedBy || "",
      action: input.operation,
      provider: input.provider,
      externalId: input.externalId || "",
      requestedState: String(input.payload?.desiredStatus || ""),
      outcome: "requested",
      attempt: 0,
    }).catch(() => undefined);
  }
  return { jobId, created, idempotencyKey };
}

/**
 * Atomically claim one due job. The lease stops two workers running the same job.
 *
 * Returns the status the job held BEFORE the claim: "verifying" means the instruction
 * already reached the provider and we are only re-checking, while "queued" means it
 * still has to be sent. Collapsing those two would leave a failed send stuck polling for
 * a confirmation that can never arrive.
 */
export async function claimNextJob() {
  await connectDB();
  const now = new Date();
  const prev = await ExecutionJob.findOneAndUpdate(
    {
      status: { $in: ["queued", "verifying"] },
      nextRunAt: { $lte: now },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }],
    },
    { $set: { status: "running", leaseUntil: new Date(Date.now() + LEASE_MS), startedAt: now }, $inc: { attempts: 1 } },
    { sort: { nextRunAt: 1 }, new: false },
  ).lean<{
    _id: { toString(): string }; operation: OperationName; provider: ProviderId;
    harvinId: string; externalId: string; projectId: string; status: string;
    payload?: Record<string, unknown>; attempts: number; maxAttempts: number; requestedBy?: string;
  } | null>();
  if (!prev) return null;
  // `prev` predates the $inc, so the live attempt number is one higher.
  return { ...prev, attempts: (prev.attempts || 0) + 1, previousStatus: prev.status };
}

export async function completeJob(jobId: string, result: unknown): Promise<void> {
  await ExecutionJob.updateOne({ _id: jobId }, {
    $set: { status: "succeeded", result, leaseUntil: null, finishedAt: new Date(), lastError: "" },
  }).catch(() => undefined);
}

/** Reschedule with backoff, or mark dead once the attempt budget is spent. */
export async function failJob(jobId: string, attempts: number, maxAttempts: number, error: string, permanent = false): Promise<"retry" | "dead"> {
  const exhausted = permanent || attempts >= maxAttempts;
  await ExecutionJob.updateOne({ _id: jobId }, {
    $set: exhausted
      ? { status: "dead", lastError: error, leaseUntil: null, finishedAt: new Date() }
      : { status: "queued", lastError: error, leaseUntil: null, nextRunAt: new Date(Date.now() + backoffFor(attempts)) },
  }).catch(() => undefined);
  return exhausted ? "dead" : "retry";
}

/** Action sent but the provider has not confirmed it yet — check again shortly. */
export async function scheduleVerification(jobId: string, attempts: number, delayMs?: number): Promise<void> {
  await ExecutionJob.updateOne({ _id: jobId }, {
    $set: { status: "verifying", leaseUntil: null, nextRunAt: new Date(Date.now() + (delayMs ?? backoffFor(attempts))) },
  }).catch(() => undefined);
}
