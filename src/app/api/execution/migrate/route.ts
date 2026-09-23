import { NextRequest, NextResponse } from "next/server";
import { planMigration, runMigration } from "@/lib/execution/migrate";
import { canViewControlCenter } from "@/lib/execution/access";
import { listEmailProviders } from "@/lib/execution";
import { capabilitiesOf } from "@/lib/execution/capabilities";
import type { ProviderId } from "@/lib/execution/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET  — preview: what would happen, what is missing, what the target cannot honour.
 * POST — perform it.
 *
 * Preview and execute deliberately share planMigration, so what the operator approves is
 * computed the same way as what actually runs.
 */
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const harvinId = req.nextUrl.searchParams.get("harvinId") || "";
  const to = (req.nextUrl.searchParams.get("to") || "") as ProviderId;
  if (!harvinId || !to) {
    return NextResponse.json({
      error: "harvinId and to are required",
      providers: listEmailProviders().map((id) => ({ id, label: capabilitiesOf(id).label })),
    }, { status: 400 });
  }

  const plan = await planMigration(harvinId, to);
  return NextResponse.json({
    ok: plan.blockers.length === 0,
    harvinId: plan.harvinId,
    campaignName: plan.campaignName,
    from: plan.from,
    to: plan.to,
    canProceed: plan.blockers.length === 0,
    blockers: plan.blockers,
    unsupported: plan.unsupported,
    mailboxes: { ready: plan.mailboxesReady, missing: plan.mailboxesMissing },
    totals: plan.totals,
    // The spec itself is large; the preview only needs its shape.
    sequenceSteps: plan.spec?.sequence?.length ?? 0,
    schedule: plan.spec?.schedule ?? null,
    cohorts: plan.cohorts.map((c) => ({
      label: c.label,
      fromStep: c.fromStep,
      leads: c.leads.length,
      remainingSteps: c.steps.length,
      firstSendInDays: c.steps[0]?.delayDays ?? 0,
    })),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const harvinId = String(body.harvinId || "");
  const to = String(body.to || "") as ProviderId;
  if (!harvinId || !to) {
    return NextResponse.json({ error: "harvinId and to are required" }, { status: 400 });
  }

  const result = await runMigration({
    harvinId, to, actor,
    acceptUnsupported: !!body.acceptUnsupported,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
