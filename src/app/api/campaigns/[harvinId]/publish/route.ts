import { NextRequest, NextResponse } from "next/server";
import { publishCampaign, planMigration } from "@/lib/execution/migrate";
import { activeBindingFor, defaultProvider } from "@/lib/execution/active-provider";
import { canViewControlCenter } from "@/lib/execution/access";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { listEmailProviders } from "@/lib/execution";
import { capabilitiesOf } from "@/lib/execution/capabilities";
import type { ProviderId } from "@/lib/execution/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// The last step: take a campaign that is already complete in Harvin and stand it up on
// whichever platform is chosen. Which platform is a runtime decision — DEFAULT_EMAIL_PROVIDER
// if nothing is specified — so moving from one vendor to another is a key and a value,
// not a change to how campaigns are built.

async function allowed(actor: string, harvinId: string): Promise<boolean> {
  if (await canViewControlCenter(actor)) return true;
  return canActorWriteCampaign(actor, harvinId);
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ harvinId: string }> }) {
  const { harvinId } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!(await allowed(actor, harvinId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const to = (req.nextUrl.searchParams.get("to") as ProviderId) || defaultProvider();
  const binding = await activeBindingFor(harvinId);
  const plan = await planMigration(harvinId, to);

  return NextResponse.json({
    ok: plan.blockers.length === 0,
    harvinId,
    campaignName: plan.campaignName,
    alreadyPublished: !!binding,
    runningOn: binding?.provider || null,
    to,
    availableProviders: listEmailProviders().map((id) => ({ id, label: capabilitiesOf(id).label })),
    canPublish: plan.blockers.length === 0,
    blockers: plan.blockers,
    unsupported: plan.unsupported,
    mailboxes: { ready: plan.mailboxesReady, missing: plan.mailboxesMissing },
    totals: plan.totals,
    sequenceSteps: plan.spec?.sequence?.length ?? 0,
    cohorts: plan.cohorts.map((c) => ({
      label: c.label, fromStep: c.fromStep, leads: c.leads.length,
      remainingSteps: c.steps.length, firstSendInDays: c.steps[0]?.delayDays ?? 0,
    })),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ harvinId: string }> }) {
  const { harvinId } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  if (!(await allowed(actor, harvinId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const to = (String(body.to || "") as ProviderId) || defaultProvider();

  // Publishing twice would create a second campaign at the provider and leave the first
  // one running — a duplicate send to the same people. Migration is the supported way to
  // move an already-published campaign.
  const binding = await activeBindingFor(harvinId);
  if (binding && !body.force) {
    return NextResponse.json({
      error: `already published on ${binding.provider} (campaign ${binding.externalId}) — use migrate to move it`,
      runningOn: binding.provider,
    }, { status: 409 });
  }

  const result = await publishCampaign({
    harvinId, to, actor, acceptUnsupported: !!body.acceptUnsupported,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
