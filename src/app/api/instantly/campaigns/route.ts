import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import Project from "@/lib/models/project";
import { listInstantlyCampaigns, instantlyConfigured } from "@/lib/instantly";
import { canOperate } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const STATUS_LABEL: Record<number, string> = {
  0: "Draft",
  1: "Active",
  2: "Paused",
  3: "Completed",
  4: "Running subsequences",
};

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await canOperate(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!instantlyConfigured()) {
    return NextResponse.json({ error: "Instantly is not connected", campaigns: [], configured: false }, { status: 503 });
  }

  await connectDB();

  let live;
  try {
    live = await listInstantlyCampaigns();
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Instantly error";
    const status = /429|rate limit/i.test(msg) ? 429 : 502;
    return NextResponse.json({ error: msg, campaigns: [], configured: true }, { status });
  }

  const bound = await ClientCampaign.find({
    activeProvider: "instantly",
    providerExternalId: { $nin: ["", null] },
    archived: { $ne: true },
  }).select("id name projectId clientName providerExternalId")
    .lean<Array<{ id: string; name?: string; projectId?: string; clientName?: string; providerExternalId?: string }>>();

  const byExternal = new Map(bound.map((b) => [String(b.providerExternalId), b]));

  const projectIds = Array.from(new Set(bound.map((b) => b.projectId).filter(Boolean))) as string[];
  const projects = projectIds.length
    ? await Project.find({ id: { $in: projectIds } }).select("id clientName").lean<Array<{ id: string; clientName?: string }>>()
    : [];
  const clientOf = new Map(projects.map((p) => [p.id, p.clientName || p.id]));

  const campaigns = live.map((c) => {
    const link = byExternal.get(String(c.id));
    return {
      externalId: String(c.id),
      name: String(c.name || ""),
      status: STATUS_LABEL[Number(c.status)] || "Unknown",
      statusCode: Number(c.status),
      senders: (c.email_list || []).length,
      linked: !!link,
      linkedTo: link ? { harvinId: link.id, name: link.name || "", projectId: link.projectId || "", client: clientOf.get(link.projectId || "") || link.clientName || "" } : null,
    };
  }).sort((a, b) => Number(a.linked) - Number(b.linked) || a.name.localeCompare(b.name));

  return NextResponse.json({
    configured: true,
    total: campaigns.length,
    linked: campaigns.filter((c) => c.linked).length,
    unlinked: campaigns.filter((c) => !c.linked).length,
    campaigns,
  });
}
