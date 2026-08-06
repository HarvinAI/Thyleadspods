import { NextRequest, NextResponse } from "next/server";
import { fetchCampaignGeneralSettings, updateCampaignGeneralSettings, type CampaignGeneralSettings } from "@/lib/smartlead";
import { canActorWriteCampaign } from "@/lib/campaign-access";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const settings = await fetchCampaignGeneralSettings(id, { force: true });
    return NextResponse.json({ ok: true, settings });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Smartlead error" }, { status: 502 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const s = (body.settings || {}) as CampaignGeneralSettings;
  try {
    await updateCampaignGeneralSettings(id, s);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Smartlead error" }, { status: 502 });
  }
}
