import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { buildCampaignSpec, specGaps } from "@/lib/execution/spec";
import { activeBindingFor, defaultProvider } from "@/lib/execution/active-provider";
import { getEmailProvider } from "@/lib/execution";
import { seedEnrolments } from "@/lib/execution/enrolment";
import { filterSuppressed } from "@/lib/execution/suppression";
import type { ProviderId, ScheduleInput, SettingsInput } from "@/lib/execution/types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// The provider-neutral way to author a campaign.
//
// The wizard used to post its schedule, sequence and senders to /api/smartlead/... — so
// the campaign could only ever be built by naming a vendor, and "switch provider" meant
// rewriting the wizard. Here the campaign is written to Harvin FIRST and forwarded to
// whichever provider it happens to be published on. A campaign that has not been
// published yet is a perfectly valid campaign; it simply has nowhere to forward to.

async function authorize(actor: string, harvinId: string): Promise<boolean> {
  await connectDB();
  const c = await ClientCampaign.findOne({ id: harvinId }).select("smartleadCampaignId").lean<{ smartleadCampaignId?: number } | null>();
  // canActorWriteCampaign is keyed on the provider campaign id for legacy reasons; an
  // unpublished campaign has none, so fall back to the Harvin id.
  return canActorWriteCampaign(actor, String(c?.smartleadCampaignId || harvinId));
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ harvinId: string }> }) {
  const { harvinId } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!(await authorize(actor, harvinId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const spec = await buildCampaignSpec(harvinId);
  if (!spec) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  const binding = await activeBindingFor(harvinId);
  return NextResponse.json({
    ok: true,
    spec: { ...spec, leads: undefined, leadCount: spec.leads.length },
    published: !!binding,
    runningOn: binding?.provider || null,
    externalId: binding?.externalId || null,
    /** Where it WOULD be published if published now. */
    wouldPublishTo: defaultProvider(),
    readyToPublish: specGaps(spec).length === 0,
    gaps: specGaps(spec),
  });
}

/**
 * Author part of the spec. Every field is optional; whatever is supplied is written to
 * Harvin and then, only if the campaign is already live somewhere, forwarded there.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ harvinId: string }> }) {
  const { harvinId } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  if (!(await authorize(actor, harvinId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const set: Record<string, unknown> = {};

  if (Array.isArray(body.sequenceSteps)) {
    set.sequenceSteps = body.sequenceSteps
      .map((s: Record<string, unknown>, i: number) => ({
        step: Number(s.step) || i + 1,
        delayDays: Math.max(0, Number(s.delayDays) || 0),
        subject: String(s.subject || ""),
        body: String(s.body || ""),
      }))
      .filter((s: { subject: string; body: string }) => s.subject.trim() || s.body.trim());
  }
  if (body.schedule && typeof body.schedule === "object") {
    for (const [k, v] of Object.entries(body.schedule as Record<string, unknown>)) {
      if (v !== undefined) set[`schedule.${k}`] = k === "startDate" && v ? new Date(String(v)) : v;
    }
  }
  if (body.settings && typeof body.settings === "object") {
    for (const [k, v] of Object.entries(body.settings as Record<string, unknown>)) {
      if (v !== undefined) set[`settings.${k}`] = v;
    }
  }
  if (Array.isArray(body.mailboxes)) {
    set.mailboxes = [...new Set(body.mailboxes.map((m: unknown) => String(m).trim().toLowerCase()).filter((m: string) => m.includes("@")))];
  }
  if (typeof body.name === "string" && body.name.trim()) set.name = body.name.trim();

  if (!Object.keys(set).length) {
    return NextResponse.json({ error: "nothing to update" }, { status: 400 });
  }

  const updated = await ClientCampaign.findOneAndUpdate({ id: harvinId }, { $set: set }, { new: true })
    .select("id").lean<{ id: string } | null>();
  if (!updated) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });

  // Forward to the provider only if this campaign is actually running somewhere. An
  // unpublished campaign is complete in Harvin and has nothing to push to yet.
  const binding = await activeBindingFor(harvinId);
  const pushed: string[] = [];
  const pushErrors: string[] = [];
  if (binding) {
    const p = getEmailProvider(binding.provider as ProviderId);
    const spec = await buildCampaignSpec(harvinId);
    if (spec) {
      const tries: Array<[string, () => Promise<{ ok: boolean; error?: string }>]> = [];
      if (set.sequenceSteps) tries.push(["sequence", () => p.pushSequence(binding.externalId, spec.sequence)]);
      if (Object.keys(set).some((k) => k.startsWith("schedule."))) {
        tries.push(["schedule", () => p.setSchedule(binding.externalId, spec.schedule as ScheduleInput)]);
      }
      if (Object.keys(set).some((k) => k.startsWith("settings."))) {
        tries.push(["settings", () => p.applySettings(binding.externalId, spec.settings as SettingsInput)]);
      }
      if (set.mailboxes) {
        tries.push(["senders", async () => {
          const listed = await p.listMailboxes();
          const byEmail = new Map((listed.data || []).map((m) => [m.email.toLowerCase(), m.externalId]));
          const ids = (set.mailboxes as string[]).map((e) => byEmail.get(e)).filter(Boolean) as string[];
          if (!ids.length) return { ok: false, error: "none of those senders are connected to this provider" };
          return p.connectMailbox(binding.externalId, ids);
        }]);
      }
      if (typeof set.name === "string") tries.push(["name", () => p.updateCampaign(binding.externalId, { name: set.name as string })]);

      for (const [label, fn] of tries) {
        const r = await fn().catch((e) => ({ ok: false, error: e instanceof Error ? e.message : "threw" }));
        if (r.ok) pushed.push(label); else pushErrors.push(`${label}: ${r.error || "failed"}`);
      }
    }
  }

  return NextResponse.json({
    ok: true,
    savedToHarvin: Object.keys(set),
    published: !!binding,
    runningOn: binding?.provider || null,
    pushed,
    pushErrors,
  });
}

/** Enrol leads. Suppression is applied in Harvin, before any provider is involved. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ harvinId: string }> }) {
  const { harvinId } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  if (!(await authorize(actor, harvinId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await connectDB();
  const camp = await ClientCampaign.findOne({ id: harvinId }).select("projectId").lean<{ projectId: string } | null>();
  if (!camp) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });

  const raw = Array.isArray(body.leads) ? body.leads : [];
  const leads = raw
    .map((l: Record<string, unknown>) => ({
      email: String(l.email || "").trim().toLowerCase(),
      firstName: String(l.firstName || l.first_name || ""),
      lastName: String(l.lastName || l.last_name || ""),
      companyName: String(l.companyName || l.company_name || l.company || ""),
    }))
    .filter((l: { email: string }) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.email));
  if (!leads.length) return NextResponse.json({ error: "no valid leads" }, { status: 400 });

  const { allowed, blocked } = await filterSuppressed(leads, camp.projectId);
  if (!allowed.length) {
    return NextResponse.json({ error: `all ${blocked.length} lead(s) are suppressed`, suppressed: blocked.length }, { status: 400 });
  }

  await seedEnrolments({ harvinId, projectId: camp.projectId, leads: allowed });

  const binding = await activeBindingFor(harvinId);
  let pushed = 0;
  let pushError = "";
  if (binding) {
    const r = await getEmailProvider(binding.provider as ProviderId)
      .addLeads(binding.externalId, allowed)
      .catch((e) => ({ ok: false, error: e instanceof Error ? e.message : "threw" } as const));
    if (r.ok) pushed = ("data" in r && r.data?.accepted) || allowed.length;
    else pushError = ("error" in r && r.error) || "push failed";
  }

  return NextResponse.json({
    ok: true,
    enrolledInHarvin: allowed.length,
    suppressed: blocked.length,
    published: !!binding,
    runningOn: binding?.provider || null,
    pushedToProvider: pushed,
    pushError,
  });
}
