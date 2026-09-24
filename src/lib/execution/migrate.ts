import { connectDB } from "@/lib/mongodb";
import ExecutionBinding from "@/lib/models/execution-binding";
import ExecutionAudit from "@/lib/models/execution-audit";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignEnrolment from "@/lib/models/campaign-enrolment";
import { getEmailProvider, hasEmailProvider } from "./provider";
import { buildCampaignSpec, specGaps, type CampaignSpec, type LeadEnrolment } from "./spec";
import { capabilitiesOf, unsupportedForSpec } from "./capabilities";
import type { ProviderId, SequenceStepInput } from "./types";

export type Cohort = {
  fromStep: number;
  steps: SequenceStepInput[];
  leads: LeadEnrolment[];
  label: string;
};

export type MigrationPlan = {
  harvinId: string;
  campaignName: string;
  from: ProviderId | null;
  to: ProviderId;
  spec: CampaignSpec;
  cohorts: Cohort[];
  mailboxesMissing: string[];
  mailboxesReady: string[];
  unsupported: string[];
  blockers: string[];
  totals: { leads: number; moving: number; finished: number; suppressed: number; terminalSkipped: number };
};

const DAY_MS = 86_400_000;

export function remainingSteps(all: SequenceStepInput[], fromStep: number, elapsedDays: number): SequenceStepInput[] {
  const rest = all.filter((s) => s.step > fromStep).sort((a, b) => a.step - b.step);
  return rest.map((s, i) => ({
    ...s,
    step: i + 1,
    delayDays: i === 0 ? Math.max(0, (Number(s.delayDays) || 0) - Math.max(0, Math.floor(elapsedDays))) : s.delayDays,
  }));
}

const daysSince = (iso: string | null): number =>
  iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY_MS)) : 0;

export function planCohorts(spec: CampaignSpec): Cohort[] {
  const byStep = new Map<number, LeadEnrolment[]>();
  for (const l of spec.leads) {
    const k = Math.max(0, Number(l.step) || 0);
    if (!byStep.has(k)) byStep.set(k, []);
    byStep.get(k)!.push(l);
  }

  const out: Cohort[] = [];
  for (const [fromStep, leads] of [...byStep.entries()].sort((a, b) => a[0] - b[0])) {
    const elapsed = leads.map((l) => daysSince(l.lastSentAt)).sort((a, b) => a - b);
    const median = elapsed.length ? elapsed[Math.floor(elapsed.length / 2)] : 0;
    const steps = remainingSteps(spec.sequence, fromStep, median);
    if (!steps.length) continue;
    out.push({
      fromStep,
      steps,
      leads,
      label: fromStep === 0
        ? "not yet contacted"
        : `already had ${fromStep} email${fromStep === 1 ? "" : "s"}`,
    });
  }
  return out;
}

export async function planMigration(harvinId: string, to: ProviderId): Promise<MigrationPlan> {
  await connectDB();
  const spec = await buildCampaignSpec(harvinId);
  const blockers: string[] = [];

  if (!spec) {
    return {
      harvinId, campaignName: "", from: null, to,
      spec: null as unknown as CampaignSpec, cohorts: [], mailboxesMissing: [], mailboxesReady: [],
      unsupported: [], blockers: ["campaign not found in Thyleads"],
      totals: { leads: 0, moving: 0, finished: 0, suppressed: 0, terminalSkipped: 0 },
    };
  }

  if (!hasEmailProvider(to)) blockers.push(`no adapter is registered for "${to}"`);
  blockers.push(...specGaps(spec));

  const current = await ExecutionBinding.findOne({ kind: "campaign", harvinId, externalId: { $ne: "" } })
    .sort({ updatedAt: -1 })
    .lean<{ provider?: string } | null>();

  let mailboxesReady: string[] = [];
  let mailboxesMissing: string[] = [...spec.mailboxes];
  if (hasEmailProvider(to)) {
    const listed = await getEmailProvider(to).listMailboxes().catch(() => ({ ok: false } as const));
    if (listed.ok) {
      const connected = new Map(((listed as { data?: Array<{ email: string; healthy: boolean }> }).data || [])
        .map((m) => [m.email.toLowerCase(), m.healthy]));
      mailboxesReady = spec.mailboxes.filter((e) => connected.has(e));
      mailboxesMissing = spec.mailboxes.filter((e) => !connected.has(e));
      const unhealthy = mailboxesReady.filter((e) => connected.get(e) === false);
      if (unhealthy.length) {
        blockers.push(`connected on ${to} but not able to send: ${unhealthy.join(", ")} — reconnect before migrating`);
      }
    } else {
      blockers.push(`could not read the sender list from ${to} — check the API key`);
    }
  }
  if (mailboxesMissing.length) {
    blockers.push(`these senders are not connected on ${capabilitiesOf(to).label} yet: ${mailboxesMissing.join(", ")}`);
  }

  const terminalSkipped = await CampaignEnrolment.countDocuments({
    harvinId, status: { $in: ["replied", "bounced", "unsubscribed", "stopped"] },
  });

  const cohorts = planCohorts(spec);
  const moving = cohorts.reduce((n, c) => n + c.leads.length, 0);
  if (spec.leads.length > 0 && moving === 0) {
    blockers.push("every lead has finished the sequence — there is nothing left to send");
  }

  return {
    harvinId,
    campaignName: spec.name,
    from: (current?.provider as ProviderId) || null,
    to,
    spec,
    cohorts,
    mailboxesMissing,
    mailboxesReady,
    unsupported: unsupportedForSpec(to, spec),
    blockers,
    totals: {
      leads: spec.leads.length,
      moving,
      finished: Math.max(0, spec.leads.length - moving),
      suppressed: spec.suppressed.length,
      terminalSkipped,
    },
  };
}

export type MigrationStep = { step: string; ok: boolean; detail?: string; ms: number };

export type PublishResult = {
  ok: boolean;
  created: Array<{ externalId: string; cohort: string; leads: number }>;
  steps: MigrationStep[];
};

export async function publishSpec(
  spec: CampaignSpec,
  to: ProviderId,
  cohorts: Cohort[],
  mailboxesReady: string[],
): Promise<PublishResult> {
  const steps: MigrationStep[] = [];
  const created: PublishResult["created"] = [];
  const provider = getEmailProvider(to);

  const run = async (label: string, fn: () => Promise<{ ok: boolean; detail?: string }>) => {
    const t = Date.now();
    try {
      const r = await fn();
      steps.push({ step: label, ok: r.ok, detail: r.detail || "", ms: Date.now() - t });
      return r.ok;
    } catch (e) {
      steps.push({ step: label, ok: false, detail: e instanceof Error ? e.message : "threw", ms: Date.now() - t });
      return false;
    }
  };

  for (const [index, cohort] of cohorts.entries()) {
    const name = cohorts.length === 1
      ? spec.name
      : `${spec.name} · ${cohort.fromStep === 0 ? "new" : `from step ${cohort.fromStep + 1}`}`;

    let externalId = "";
    const ok = await run(`create "${name}"`, async () => {
      const r = await provider.createCampaign({ name });
      externalId = r.data?.externalId || "";
      return { ok: r.ok && !!externalId, detail: r.ok ? `id=${externalId}` : r.error };
    });
    if (!ok) break;

    await run(`sequence (${cohort.steps.length} steps)`, async () => {
      const r = await provider.pushSequence(externalId, cohort.steps);
      return { ok: r.ok, detail: r.error };
    });
    await run("schedule", async () => {
      const r = await provider.setSchedule(externalId, spec.schedule);
      return { ok: r.ok, detail: r.error };
    });
    await run("settings", async () => {
      const r = await provider.applySettings(externalId, spec.settings);
      return { ok: r.ok, detail: r.error };
    });
    await run(`attach ${mailboxesReady.length} sender(s)`, async () => {
      const listed = await provider.listMailboxes();
      const byEmail = new Map((listed.data || []).map((m) => [m.email.toLowerCase(), m.externalId]));
      const ids = mailboxesReady.map((e) => byEmail.get(e)).filter(Boolean) as string[];
      if (!ids.length) return { ok: false, detail: "no sender ids resolved" };
      const r = await provider.connectMailbox(externalId, ids);
      return { ok: r.ok, detail: r.error };
    });
    await run(`enrol ${cohort.leads.length} lead(s) — ${cohort.label}`, async () => {
      const r = await provider.addLeads(externalId, cohort.leads.map((l) => ({
        email: l.email, firstName: l.firstName, lastName: l.lastName,
        companyName: l.companyName, customFields: l.customFields,
      })));
      return { ok: r.ok, detail: r.error };
    });

    await run(`verify "${name}" on ${to}`, async () => {
      const st = await provider.getCampaignStatus(externalId);
      if (!st.ok) return { ok: false, detail: st.error || "created but could not be read back" };
      return { ok: true, detail: `provider reports "${st.data?.status || "unknown"}"` };
    });

    created.push({ externalId, cohort: cohort.label, leads: cohort.leads.length });

    const bindingId = index === 0 ? spec.harvinId : `${spec.harvinId}#step${cohort.fromStep}`;
    await ExecutionBinding.updateOne(
      { kind: "campaign", harvinId: bindingId, provider: to },
      {
        $set: {
          externalId, channel: "email", projectId: spec.projectId,
          desiredStatus: spec.desiredStatus, syncStatus: "pending", lastDesiredAt: new Date(), lastError: "",
          ...(bindingId === spec.harvinId ? {} : { meta: { continuationOf: spec.harvinId, fromStep: cohort.fromStep } }),
        },
      },
      { upsert: true },
    );

    if (spec.desiredStatus === "running") {
      await run(`start "${name}"`, async () => {
        const r = await provider.startCampaign(externalId);
        return { ok: r.ok, detail: r.error };
      });
    }
  }

  return { ok: steps.every((s) => s.ok) && created.length > 0, created, steps };
}

export type MigrationResult = {
  ok: boolean;
  harvinId: string;
  to: ProviderId;
  created: Array<{ externalId: string; cohort: string; leads: number }>;
  steps: MigrationStep[];
  oldPaused: boolean;
  error?: string;
};

export async function runMigration(input: {
  harvinId: string;
  to: ProviderId;
  actor?: string;
  acceptUnsupported?: boolean;
  force?: boolean;
}): Promise<MigrationResult> {
  const { harvinId, to } = input;

  const already = await ExecutionBinding.findOne({ kind: "campaign", harvinId, provider: to, externalId: { $ne: "" } })
    .lean<{ externalId?: string } | null>();
  if (already?.externalId && !input.force) {
    return {
      ok: false, harvinId, to, created: [], steps: [], oldPaused: false,
      error: `already migrated to ${to} as ${already.externalId} — moving it again would create a duplicate campaign`,
    };
  }

  const plan = await planMigration(harvinId, to);
  if (plan.blockers.length) {
    return { ok: false, harvinId, to, created: [], steps: [], oldPaused: false, error: plan.blockers.join("; ") };
  }
  if (plan.unsupported.length && !input.acceptUnsupported) {
    return {
      ok: false, harvinId, to, created: [], steps: [], oldPaused: false,
      error: `${to} cannot honour part of this campaign: ${plan.unsupported.join("; ")}`,
    };
  }

  const published = await publishSpec(plan.spec, to, plan.cohorts, plan.mailboxesReady);
  const steps = [...published.steps];

  let oldPaused = false;
  if (published.ok && plan.from && plan.from !== to) {
    const old = await ExecutionBinding.findOne({ kind: "campaign", harvinId, provider: plan.from })
      .lean<{ externalId?: string } | null>();
    if (old?.externalId && hasEmailProvider(plan.from)) {
      const t = Date.now();
      const r = await getEmailProvider(plan.from as ProviderId).pauseCampaign(old.externalId).catch(() => ({ ok: false, error: "pause threw" } as const));
      oldPaused = !!r.ok;
      steps.push({
        step: `pause the ${plan.from} campaign (kept for the reply tail)`,
        ok: oldPaused, detail: r.ok ? "" : (r as { error?: string }).error || "", ms: Date.now() - t,
      });
      await ExecutionBinding.updateOne(
        { kind: "campaign", harvinId, provider: plan.from },
        { $set: { desiredStatus: "paused", syncStatus: "pending", meta: { retiredBy: to, retiredAt: new Date() } } },
      ).catch(() => undefined);
    }
  }

  const allOk = published.ok && steps.every((s) => s.ok);
  const landedOn = published.created[0]?.externalId || "";
  if (allOk && landedOn) {
    await ClientCampaign.updateOne(
      { id: harvinId },
      { $set: { activeProvider: to, providerExternalId: landedOn } },
    ).catch(() => undefined);
    await CampaignEnrolment.updateMany({ harvinId }, { $set: { syncedAt: new Date() } }).catch(() => undefined);
  }

  await ExecutionAudit.create({
    harvinId, projectId: plan.spec.projectId, actorEmail: input.actor || "",
    action: "migrateProvider", provider: to,
    externalId: published.created[0]?.externalId || "",
    outcome: allOk ? "verified" : "failed",
    providerResponse: { from: plan.from, to, created: published.created, steps },
    error: allOk ? "" : "one or more migration steps failed",
  }).catch(() => undefined);

  return {
    ok: allOk, harvinId, to, created: published.created, steps, oldPaused,
    error: allOk ? undefined : "one or more migration steps failed — the old campaign was left running",
  };
}

export async function publishCampaign(input: {
  harvinId: string;
  to: ProviderId;
  actor?: string;
  acceptUnsupported?: boolean;
}): Promise<MigrationResult> {
  const { harvinId, to } = input;
  const plan = await planMigration(harvinId, to);
  if (plan.blockers.length) {
    return { ok: false, harvinId, to, created: [], steps: [], oldPaused: false, error: plan.blockers.join("; ") };
  }
  if (plan.unsupported.length && !input.acceptUnsupported) {
    return {
      ok: false, harvinId, to, created: [], steps: [], oldPaused: false,
      error: `${to} cannot honour part of this campaign: ${plan.unsupported.join("; ")}`,
    };
  }
  const published = await publishSpec(plan.spec, to, plan.cohorts, plan.mailboxesReady);
  if (published.ok && published.created[0]?.externalId) {
    await ClientCampaign.updateOne(
      { id: harvinId },
      { $set: { activeProvider: to, providerExternalId: published.created[0].externalId } },
    ).catch(() => undefined);
  }
  await ExecutionAudit.create({
    harvinId, projectId: plan.spec.projectId, actorEmail: input.actor || "",
    action: "publishCampaign", provider: to,
    externalId: published.created[0]?.externalId || "",
    outcome: published.ok ? "verified" : "failed",
    providerResponse: { to, created: published.created, steps: published.steps },
  }).catch(() => undefined);
  return {
    ok: published.ok, harvinId, to, created: published.created, steps: published.steps, oldPaused: false,
    error: published.ok ? undefined : "one or more publish steps failed",
  };
}
