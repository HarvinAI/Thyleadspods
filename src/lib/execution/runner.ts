import { connectDB } from "@/lib/mongodb";
import ExecutionBinding from "@/lib/models/execution-binding";
import ExecutionAudit from "@/lib/models/execution-audit";
import { getEmailProvider } from "./provider";
import { claimNextJob, completeJob, failJob, scheduleVerification } from "./queue";
import type { DesiredStatus, LeadInput, ProviderResult, ScheduleInput, SequenceStepInput, SettingsInput } from "./types";

// Executes one queued job: perform the action, then VERIFY it against the provider.
// "The API returned 200" is not success — the campaign actually being stopped is.

const DESIRED_TO_PROVIDER: Record<string, string> = {
  running: "running", paused: "paused", stopped: "stopped", draft: "draft", completed: "completed",
};

async function audit(entry: Record<string, unknown>) {
  await ExecutionAudit.create(entry).catch(() => undefined);
}

/**
 * Turn Harvin's portable sender identities (email addresses) into whatever account ids
 * the current provider uses. Storing provider ids on the campaign instead would make the
 * sender list unusable the moment the provider changes.
 */
async function resolveMailboxIds(provider: string, emails: string[]): Promise<{ ids: string[]; missing: string[] }> {
  const p = getEmailProvider(provider as never);
  const listed = await p.listMailboxes();
  if (!listed.ok) return { ids: [], missing: emails };
  const byEmail = new Map((listed.data || []).map((m) => [m.email.toLowerCase(), m.externalId]));
  const ids: string[] = [];
  const missing: string[] = [];
  for (const e of emails) {
    const id = byEmail.get(e.toLowerCase());
    if (id) ids.push(id); else missing.push(e);
  }
  return { ids, missing };
}

async function perform(job: {
  operation: string; provider: string; externalId: string; payload?: Record<string, unknown>;
}): Promise<ProviderResult> {
  const p = getEmailProvider(job.provider as never);
  const ext = job.externalId;
  switch (job.operation) {
    case "startCampaign": return p.startCampaign(ext);
    case "pauseCampaign": return p.pauseCampaign(ext);
    case "stopCampaign": return p.stopCampaign(ext);
    case "addLeads": return p.addLeads(ext, (job.payload?.leads || []) as LeadInput[]);
    case "pushSequence": return p.pushSequence(ext, (job.payload?.steps || []) as SequenceStepInput[]);
    case "connectMailbox": {
      const emails = (job.payload?.mailboxEmails || []) as string[];
      if (emails.length) {
        const { ids, missing } = await resolveMailboxIds(job.provider, emails);
        if (!ids.length) {
          // Permanent: the addresses are simply not connected on this provider yet, and
          // retrying cannot connect them — a human has to authorise the mailbox there.
          return { ok: false, error: `none of these senders are connected to ${job.provider}: ${missing.join(", ")}`, permanent: true };
        }
        const r = await p.connectMailbox(ext, ids);
        if (r.ok && missing.length) {
          return { ...r, error: `attached ${ids.length}, but not connected to ${job.provider}: ${missing.join(", ")}` };
        }
        return r;
      }
      return p.connectMailbox(ext, (job.payload?.mailboxIds || []) as string[]);
    }
    case "setSchedule": return p.setSchedule(ext, job.payload?.schedule as unknown as ScheduleInput);
    case "applySettings": return p.applySettings(ext, job.payload?.settings as unknown as SettingsInput);
    case "disconnectMailbox": return p.disconnectMailbox(ext, (job.payload?.mailboxIds || []) as string[]);
    case "updateCampaign": return p.updateCampaign(ext, { name: String(job.payload?.name || "") });
    default: return { ok: false, error: `unknown operation ${job.operation}`, permanent: true };
  }
}

const STATUS_OPS = new Set(["startCampaign", "pauseCampaign", "stopCampaign"]);

export async function runOneJob(): Promise<"idle" | "done" | "retry" | "dead"> {
  const job = await claimNextJob();
  if (!job) return "idle";
  const jobId = job._id.toString();

  if (!job.externalId) {
    await failJob(jobId, job.attempts, job.maxAttempts, "campaign is not bound to a provider", true);
    await audit({ harvinId: job.harvinId, projectId: job.projectId, jobId, action: job.operation, provider: job.provider, outcome: "dead", error: "unbound", attempt: job.attempts });
    return "dead";
  }

  const desired = String(job.payload?.desiredStatus || "") as DesiredStatus;

  try {
    // Only a job that was already sent (status "verifying") skips the write and re-checks;
    // a job that is merely being retried after a FAILED send must actually send again.
    const alreadySent = job.previousStatus === "verifying" && STATUS_OPS.has(job.operation);
    const res = alreadySent ? { ok: true } as ProviderResult : await perform(job);

    await audit({
      harvinId: job.harvinId, projectId: job.projectId, jobId, actorEmail: job.requestedBy || "",
      action: job.operation, provider: job.provider, externalId: job.externalId,
      requestedState: desired, outcome: res.ok ? "sent" : "failed",
      attempt: job.attempts, providerResponse: res.raw, error: res.error || "",
    });

    if (!res.ok) {
      const outcome = await failJob(jobId, job.attempts, job.maxAttempts, res.error || "provider error", res.permanent);
      await ExecutionBinding.updateOne(
        { kind: "campaign", harvinId: job.harvinId, provider: job.provider },
        { $set: { syncStatus: outcome === "dead" ? "failed" : "pending", lastError: res.error || "" } },
      ).catch(() => undefined);
      return outcome;
    }

    if (!STATUS_OPS.has(job.operation)) {
      await completeJob(jobId, res.data ?? null);
      await ExecutionBinding.updateOne(
        { kind: "campaign", harvinId: job.harvinId, provider: job.provider },
        { $set: { syncStatus: "synced", lastVerifiedAt: new Date(), lastError: "" } },
      ).catch(() => undefined);
      return "done";
    }

    // Verification: ask the provider what it now believes, and only call it done when
    // that matches what the operator asked for.
    const check = await getEmailProvider(job.provider as never).getCampaignStatus(job.externalId);
    const observed = check.ok ? String(check.data?.status || "unknown") : "unknown";
    const matches = observed === DESIRED_TO_PROVIDER[desired];

    await ExecutionBinding.updateOne(
      { kind: "campaign", harvinId: job.harvinId, provider: job.provider },
      {
        $set: {
          providerStatus: observed,
          syncStatus: matches ? "synced" : "pending",
          lastVerifiedAt: new Date(),
          lastError: matches ? "" : `provider reports "${observed}", wanted "${desired}"`,
        },
      },
    ).catch(() => undefined);

    await audit({
      harvinId: job.harvinId, projectId: job.projectId, jobId, actorEmail: job.requestedBy || "",
      action: job.operation, provider: job.provider, externalId: job.externalId,
      requestedState: desired, observedState: observed,
      outcome: matches ? "verified" : "retried", attempt: job.attempts,
    });

    if (matches) { await completeJob(jobId, { verified: observed }); return "done"; }

    if (job.attempts >= job.maxAttempts) {
      await failJob(jobId, job.attempts, job.maxAttempts, `never reached "${desired}" (last saw "${observed}")`, false);
      await ExecutionBinding.updateOne(
        { kind: "campaign", harvinId: job.harvinId, provider: job.provider },
        { $set: { syncStatus: "drifted" } },
      ).catch(() => undefined);
      return "dead";
    }
    await scheduleVerification(jobId, job.attempts);
    return "retry";
  } catch (e) {
    const msg = e instanceof Error ? e.message : "runner error";
    const outcome = await failJob(jobId, job.attempts, job.maxAttempts, msg);
    await audit({ harvinId: job.harvinId, projectId: job.projectId, jobId, action: job.operation, provider: job.provider, outcome: outcome === "dead" ? "dead" : "failed", error: msg, attempt: job.attempts });
    return outcome;
  }
}

/** Drain up to `max` due jobs. Returns how many were processed. */
export async function drainJobs(max = 25): Promise<number> {
  await connectDB();
  let n = 0;
  for (let i = 0; i < max; i++) {
    const r = await runOneJob();
    if (r === "idle") break;
    n++;
  }
  return n;
}
