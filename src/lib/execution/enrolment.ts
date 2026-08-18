import { connectDB } from "@/lib/mongodb";
import CampaignEnrolment from "@/lib/models/campaign-enrolment";
import { suppress } from "./suppression";

// Keeping Harvin's own record of where every lead stands.
//
// This is written from the same sync that already reads per-lead activity, so it costs no
// extra provider calls — it just stops that knowledge from being thrown away once the
// charts have been drawn.

export type EnrolmentObservation = {
  email: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  customFields?: Record<string, string>;
  /** Highest step observed as delivered. */
  step?: number;
  lastSentAt?: string | Date | null;
  replied?: boolean;
  bounced?: boolean;
  unsubscribed?: boolean;
  /** Provider's own id for this lead, for reconciliation only. */
  providerLeadId?: string;
};

const norm = (e: string): string => String(e || "").trim().toLowerCase();

function statusFor(o: EnrolmentObservation, sequenceLength: number): string {
  if (o.unsubscribed) return "unsubscribed";
  if (o.bounced) return "bounced";
  if (o.replied) return "replied";
  const step = Number(o.step) || 0;
  if (sequenceLength > 0 && step >= sequenceLength) return "completed";
  return step > 0 ? "in_sequence" : "pending";
}

/**
 * Persist what the provider currently shows for these leads.
 *
 * Step is merged upward, never downward: a bounded sample can miss activity it already
 * reported, and letting a partial page walk a lead back to step 1 would make a later
 * migration re-send emails that person has already had.
 */
export async function recordEnrolments(input: {
  harvinId: string;
  projectId: string;
  provider: string;
  sequenceLength: number;
  observations: EnrolmentObservation[];
}): Promise<{ written: number; suppressed: number }> {
  const rows = input.observations.filter((o) => norm(o.email).includes("@"));
  if (!rows.length) return { written: 0, suppressed: 0 };
  await connectDB();

  const ops: Parameters<typeof CampaignEnrolment.bulkWrite>[0] = [];
  const toSuppress: string[] = [];
  for (const o of rows) {
    const email = norm(o.email);
    const step = Math.max(0, Number(o.step) || 0);
    const status = statusFor(o, input.sequenceLength);

    // An unsubscribe or hard bounce is a standing instruction, not a campaign detail —
    // promote it to the suppression list so it outlives both the campaign and the vendor.
    if (o.unsubscribed || o.bounced) toSuppress.push(email);

    const set: Record<string, unknown> = { status, projectId: input.projectId };
    if (o.firstName) set.firstName = o.firstName;
    if (o.lastName) set.lastName = o.lastName;
    if (o.companyName) set.companyName = o.companyName;
    if (o.customFields) set.customFields = o.customFields;
    if (o.lastSentAt) set.lastSentAt = new Date(o.lastSentAt);
    if (o.providerLeadId) set[`providerLeadIds.${input.provider}`] = String(o.providerLeadId);
    set.syncedAt = new Date();

    ops.push({
      updateOne: {
        filter: { harvinId: input.harvinId, email },
        update: { $set: set, $max: { step }, $setOnInsert: { addedAt: new Date() } },
        upsert: true,
      },
    });
  }

  const res = await CampaignEnrolment.bulkWrite(ops, { ordered: false }).catch(() => null);

  let suppressed = 0;
  for (const email of [...new Set(toSuppress)]) {
    const row = rows.find((r) => norm(r.email) === email);
    const ok = await suppress({
      email,
      projectId: input.projectId,
      reason: row?.unsubscribed ? "unsubscribed" : "hard_bounce",
      source: input.provider,
      harvinId: input.harvinId,
    });
    if (ok) suppressed++;
  }

  return {
    written: res ? (res.upsertedCount || 0) + (res.modifiedCount || 0) : 0,
    suppressed,
  };
}

/** Enrol leads Harvin is adding itself, before any provider has seen them. */
export async function seedEnrolments(input: {
  harvinId: string;
  projectId: string;
  leads: Array<{ email: string; firstName?: string; lastName?: string; companyName?: string; customFields?: Record<string, string> }>;
}): Promise<number> {
  const rows = input.leads.filter((l) => norm(l.email).includes("@"));
  if (!rows.length) return 0;
  await connectDB();
  const ops: Parameters<typeof CampaignEnrolment.bulkWrite>[0] = rows.map((l) => ({
    updateOne: {
      filter: { harvinId: input.harvinId, email: norm(l.email) },
      update: {
        // Only $setOnInsert for progress: re-adding a lead must never reset someone who
        // is already three emails into the sequence.
        $set: {
          projectId: input.projectId,
          firstName: l.firstName || "", lastName: l.lastName || "",
          companyName: l.companyName || "", customFields: l.customFields,
        },
        $setOnInsert: { step: 0, status: "pending", addedAt: new Date() },
      },
      upsert: true,
    },
  }));
  const res = await CampaignEnrolment.bulkWrite(ops, { ordered: false }).catch(() => null);
  return res ? res.upsertedCount || 0 : 0;
}
