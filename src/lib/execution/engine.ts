import { connectDB } from "@/lib/mongodb";
import ExecutionBinding from "@/lib/models/execution-binding";
import ExecutionAudit from "@/lib/models/execution-audit";
import { enqueue } from "./queue";
import { getEmailProvider } from "./provider";
import type { DesiredStatus, LeadInput, ProviderId, ScheduleInput, SequenceStepInput, SettingsInput } from "./types";
import { filterSuppressed } from "./suppression";

type Ctx = { harvinId: string; projectId?: string; actor?: string; provider?: ProviderId };

async function bindingFor(harvinId: string, provider: ProviderId) {
  await connectDB();
  return ExecutionBinding.findOne({ kind: "campaign", harvinId, provider })
    .lean<{ externalId?: string; desiredStatus?: string; providerStatus?: string } | null>();
}

function providerId(explicit?: ProviderId): ProviderId {
  return explicit || (process.env.DEFAULT_EMAIL_PROVIDER as ProviderId) || "smartlead";
}

async function requestStatus(ctx: Ctx, desired: DesiredStatus, operation: "startCampaign" | "pauseCampaign" | "stopCampaign") {
  const provider = providerId(ctx.provider);
  await connectDB();
  const existing = await bindingFor(ctx.harvinId, provider);

  await ExecutionBinding.updateOne(
    { kind: "campaign", harvinId: ctx.harvinId, provider },
    {
      $set: { desiredStatus: desired, syncStatus: "pending", lastDesiredAt: new Date(), lastError: "" },
      $setOnInsert: { channel: "email", projectId: ctx.projectId || "", externalId: existing?.externalId || "" },
    },
    { upsert: true },
  );

  const job = await enqueue({
    operation,
    provider,
    harvinId: ctx.harvinId,
    externalId: existing?.externalId || "",
    projectId: ctx.projectId,
    requestedBy: ctx.actor,
    payload: { desiredStatus: desired },
    nonce: `${desired}:${Math.floor(Date.now() / 60_000)}`,
  });

  return { ok: true as const, ...job, desiredStatus: desired };
}

export const emailEngine = {
  startCampaign: (ctx: Ctx) => requestStatus(ctx, "running", "startCampaign"),
  pauseCampaign: (ctx: Ctx) => requestStatus(ctx, "paused", "pauseCampaign"),
  stopCampaign: (ctx: Ctx) => requestStatus(ctx, "stopped", "stopCampaign"),

  async addLeads(ctx: Ctx, leads: LeadInput[]) {
    const provider = providerId(ctx.provider);
    const b = await bindingFor(ctx.harvinId, provider);
    const { allowed, blocked } = await filterSuppressed(leads, ctx.projectId);
    if (!allowed.length) {
      return { jobId: "", created: false, idempotencyKey: "", suppressed: blocked.length, accepted: 0 };
    }
    const job = await enqueue({
      operation: "addLeads", provider, harvinId: ctx.harvinId,
      externalId: b?.externalId || "", projectId: ctx.projectId, requestedBy: ctx.actor,
      payload: { leads: allowed },
    });
    return { ...job, suppressed: blocked.length, accepted: allowed.length };
  },

  async setMailboxes(ctx: Ctx, emails: string[]) {
    const provider = providerId(ctx.provider);
    const b = await bindingFor(ctx.harvinId, provider);
    return enqueue({
      operation: "connectMailbox", provider, harvinId: ctx.harvinId,
      externalId: b?.externalId || "", projectId: ctx.projectId, requestedBy: ctx.actor,
      payload: { mailboxEmails: emails.map((e) => e.trim().toLowerCase()).filter(Boolean) },
    });
  },

  async setSchedule(ctx: Ctx, schedule: ScheduleInput) {
    const provider = providerId(ctx.provider);
    const b = await bindingFor(ctx.harvinId, provider);
    return enqueue({
      operation: "setSchedule", provider, harvinId: ctx.harvinId,
      externalId: b?.externalId || "", projectId: ctx.projectId, requestedBy: ctx.actor,
      payload: { schedule: schedule as unknown as Record<string, unknown> },
    });
  },

  async applySettings(ctx: Ctx, settings: SettingsInput) {
    const provider = providerId(ctx.provider);
    const b = await bindingFor(ctx.harvinId, provider);
    return enqueue({
      operation: "applySettings", provider, harvinId: ctx.harvinId,
      externalId: b?.externalId || "", projectId: ctx.projectId, requestedBy: ctx.actor,
      payload: { settings: settings as unknown as Record<string, unknown> },
    });
  },

  async createCampaign(ctx: Ctx & { name: string }) {
    const provider = providerId(ctx.provider);
    const r = await getEmailProvider(provider).createCampaign({ name: ctx.name });
    if (!r.ok || !r.data?.externalId) {
      return { ok: false as const, error: r.error || "provider did not return a campaign id" };
    }
    await emailEngine.bind({
      harvinId: ctx.harvinId, provider, externalId: r.data.externalId,
      projectId: ctx.projectId, actor: ctx.actor,
    });
    return { ok: true as const, provider, externalId: r.data.externalId };
  },

  async resolve(harvinId: string, provider?: ProviderId) {
    const p = providerId(provider);
    const b = await bindingFor(harvinId, p);
    return b?.externalId ? { provider: p, externalId: b.externalId } : null;
  },

  async pushSequence(ctx: Ctx, steps: SequenceStepInput[]) {
    const provider = providerId(ctx.provider);
    const b = await bindingFor(ctx.harvinId, provider);
    return enqueue({
      operation: "pushSequence", provider, harvinId: ctx.harvinId,
      externalId: b?.externalId || "", projectId: ctx.projectId, requestedBy: ctx.actor,
      payload: { steps },
    });
  },

  async getCampaignStats(ctx: Ctx) {
    const provider = providerId(ctx.provider);
    const b = await bindingFor(ctx.harvinId, provider);
    if (!b?.externalId) return { ok: false as const, error: "campaign is not bound to a provider yet" };
    return getEmailProvider(provider).getCampaignStats(b.externalId);
  },

  async bind(input: { harvinId: string; provider: ProviderId; externalId: string; projectId?: string; actor?: string }) {
    await connectDB();
    await ExecutionBinding.updateOne(
      { kind: "campaign", harvinId: input.harvinId, provider: input.provider },
      {
        $set: { externalId: String(input.externalId), syncStatus: "pending", projectId: input.projectId || "" },
        $setOnInsert: { channel: "email", desiredStatus: "draft", providerStatus: "unknown" },
      },
      { upsert: true },
    );
    await ExecutionAudit.create({
      harvinId: input.harvinId, projectId: input.projectId || "", actorEmail: input.actor || "",
      action: "bindProvider", provider: input.provider, externalId: String(input.externalId), outcome: "verified",
    }).catch(() => undefined);
    return { ok: true as const };
  },
};

export type EmailEngine = typeof emailEngine;
