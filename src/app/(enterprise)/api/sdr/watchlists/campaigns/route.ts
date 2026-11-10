import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import ClientCampaign from "@/lib/models/client-campaign";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await sdrIdentity(req.nextUrl.searchParams.get("actor") || "", { allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  if (me.projectIds.length === 0) return NextResponse.json({ campaigns: [] });
  await connectDB();
  const docs = await ClientCampaign.find({
    projectId: { $in: me.projectIds },
    archived: { $ne: true },
    status: { $nin: ["archived", "completed"] },
    smartleadCampaignId: { $ne: null },
  }).sort({ updatedAt: -1 }).limit(200).select("id name status projectId clientName smartleadCampaignId")
    .lean<Array<{ id: string; name: string; status?: string; projectId: string; clientName?: string; smartleadCampaignId?: number | null }>>();
  return NextResponse.json({
    campaigns: docs.map((c) => ({ id: c.id, name: c.name, status: c.status || "", projectId: c.projectId, client: c.clientName || "" })),
  });
}
