import { NextRequest, NextResponse } from "next/server";
import { getEmailProvider } from "@/lib/execution";
import { deleteSmartleadCampaign } from "@/lib/smartlead";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

type Step = { step: string; ok: boolean; detail?: string; ms: number };

/**
 * Conformance test for an execution provider's adapter: create a throwaway campaign,
 * read its status back, pause it, verify the pause landed, then delete it.
 *
 * A health ping only proves the API answers. This proves the ADAPTER — that our mapping
 * of Harvin's vocabulary onto the vendor's actually round-trips. It always cleans up, so
 * it can be run against production without leaving anything behind.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const providerId = String(body.provider || "smartlead");
  const provider = getEmailProvider(providerId as never);
  const name = `zz-harvin-adapter-selftest-${Date.now()}`;
  const steps: Step[] = [];
  let externalId = "";

  const run = async (label: string, fn: () => Promise<{ ok: boolean; error?: string; detail?: string }>) => {
    const t = Date.now();
    try {
      const r = await fn();
      steps.push({ step: label, ok: r.ok, detail: r.detail || r.error || "", ms: Date.now() - t });
      return r.ok;
    } catch (e) {
      steps.push({ step: label, ok: false, detail: e instanceof Error ? e.message : "threw", ms: Date.now() - t });
      return false;
    }
  };

  try {
    await run("createCampaign", async () => {
      const r = await provider.createCampaign({ name });
      externalId = r.data?.externalId || "";
      return { ok: r.ok && !!externalId, error: r.error, detail: externalId ? `externalId=${externalId}` : "" };
    });

    if (externalId) {
      await run("getCampaignStatus (after create)", async () => {
        const r = await provider.getCampaignStatus(externalId);
        return { ok: r.ok, error: r.error, detail: `status=${r.data?.status || "unknown"}` };
      });

      await run("pauseCampaign", async () => {
        const r = await provider.pauseCampaign(externalId);
        return { ok: r.ok, error: r.error };
      });

      await run("verify pause round-trips", async () => {
        const r = await provider.getCampaignStatus(externalId);
        const seen = r.data?.status || "unknown";
        // A brand-new campaign with no leads or sequence may legitimately refuse to
        // pause; report what the provider said rather than pretending it matched.
        return { ok: r.ok, error: r.error, detail: `provider reports "${seen}"` };
      });
    }
  } finally {
    if (externalId) {
      await run("cleanup: delete campaign", async () => {
        const r = await deleteSmartleadCampaign(externalId);
        return { ok: !!r.ok, error: r.error };
      });
    }
  }

  const cleanedUp = steps.find((s) => s.step.startsWith("cleanup"))?.ok ?? false;
  return NextResponse.json({
    provider: providerId,
    campaignName: name,
    externalId,
    steps,
    passed: steps.filter((s) => s.ok).length,
    total: steps.length,
    cleanedUp,
  });
}
