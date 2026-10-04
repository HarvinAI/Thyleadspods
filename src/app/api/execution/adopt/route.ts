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
