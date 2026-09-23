import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import Project from "@/lib/models/project";
import { emailEngine } from "@/lib/execution/engine";
import { hasEmailProvider } from "@/lib/execution/provider";
import { canOperate } from "@/lib/execution/access";
import { syncProviderSnapshot } from "@/lib/provider-campaign-sync";
import type { ProviderId } from "@/lib/execution/types";

/**
 * Adopt a campaign that already exists on the provider.
 *
 * The rest of the engine assumes Harvin authored the campaign and published it. This is
 * the other direction: somebody built and launched a campaign in Instantly (or Smartlead)
 * directly, and wants it to appear against a client here — its counters on the card, its
 * numbers in the reports — without recreating it and abandoning the leads already in
 * flight. So the external id is bound to a Harvin campaign row rather than a new campaign
 * being pushed out.
 *
 * Distinct from /api/execution/migrate, which takes a campaign we own and rebuilds it on
 * another provider. Adoption creates nothing on the provider's side at all.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canOperate(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const provider = String(body.provider || "").trim() as ProviderId;
  const externalId = String(body.externalId || "").trim();
  const projectId = String(body.projectId || "").trim();
  const harvinIdIn = String(body.harvinId || "").trim();
  const nameIn = String(body.name || "").trim();

  if (!hasEmailProvider(provider)) {
    return NextResponse.json({ error: `unknown provider "${provider}"` }, { status: 400 });
  }
  if (!externalId) return NextResponse.json({ error: "externalId required" }, { status: 400 });
  if (!harvinIdIn && !projectId) {
    return NextResponse.json({ error: "projectId required (or harvinId, to adopt onto an existing campaign)" }, { status: 400 });
  }

  await connectDB();

  // One external campaign, one Harvin campaign. Adopting the same id twice must update
  // the binding it already has rather than leave two rows claiming the same campaign and
  // two cards counting the same sends.
  const existingBound = externalId
    ? await ClientCampaign.findOne({ providerExternalId: externalId, activeProvider: provider })
        .select("id projectId name").lean<{ id: string; projectId?: string; name?: string } | null>()
    : null;

  let campaign = harvinIdIn
    ? await ClientCampaign.findOne({ id: harvinIdIn }).select("id projectId name").lean<{ id: string; projectId?: string; name?: string } | null>()
    : existingBound;

  if (harvinIdIn && !campaign) return NextResponse.json({ error: `no campaign ${harvinIdIn}` }, { status: 404 });

  if (!campaign) {
    const project = await Project.findOne({ id: projectId }).select("id clientName").lean<{ id: string; clientName?: string } | null>();
    if (!project) return NextResponse.json({ error: `no project ${projectId}` }, { status: 404 });
    const id = `cmp_${randomUUID()}`;
    // Named after the provider's campaign where a name was given; otherwise the id, which
    // is at least unambiguous until the first sync reads the real name back.
    const name = nameIn || `${project.clientName || projectId} — ${externalId.slice(0, 8)}`;
    await ClientCampaign.create({
      id,
      projectId: project.id,
      clientName: project.clientName || "",
      name,
      status: "active",
      month: new Date().toLocaleDateString("en-US", { month: "long" }),
      year: new Date().getFullYear(),
      createdBy: actor,
      archived: false,
    });
    campaign = { id, projectId: project.id, name };
  }

  await ClientCampaign.updateOne(
    { id: campaign.id },
    { $set: { activeProvider: provider, providerExternalId: externalId, ...(nameIn ? { name: nameIn } : {}) } },
  );

  await emailEngine.bind({
    harvinId: campaign.id,
    provider,
    externalId,
    projectId: campaign.projectId || projectId,
    actor,
  });

  // Pull the counters straight away: an adopted campaign that shows zeros until the next
  // background tick looks like it failed to adopt.
  const synced = await syncProviderSnapshot({ id: campaign.id, projectId: campaign.projectId || projectId, provider, externalId })
    .catch(() => false);

  return NextResponse.json({
    ok: true,
    harvinId: campaign.id,
    projectId: campaign.projectId || projectId,
    provider,
    externalId,
    synced,
    reusedExisting: !!existingBound && existingBound.id === campaign.id,
  });
}
