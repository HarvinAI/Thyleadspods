import { NextRequest, NextResponse } from "next/server";
import { fetchCampaignGeneralSettings, updateCampaignGeneralSettings, type CampaignGeneralSettings } from "@/lib/smartlead";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { persistSettings } from "@/lib/execution/spec-writer";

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
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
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
    // Mirror the choice into Harvin's own spec. Smartlead expresses tracking as opt-OUT
    // flags, so they are inverted back into Harvin's positive form here.
    const track = Array.isArray(s.track_settings) ? s.track_settings.map(String) : null;
    await persistSettings(id, {
      stopOn: s.stop_lead_settings === "CLICK_ON_A_LINK" ? "click"
        : s.stop_lead_settings === "OPEN_AN_EMAIL" ? "open"
        : s.stop_lead_settings ? "reply" : undefined,
      trackOpens: track ? !track.some((t) => t.includes("EMAIL_OPEN")) : undefined,
      trackClicks: track ? !track.some((t) => t.includes("LINK_CLICK")) : undefined,
      plainText: typeof s.send_as_plain_text === "boolean" ? s.send_as_plain_text : undefined,
      espMatching: typeof s.enable_ai_esp_matching === "boolean" ? s.enable_ai_esp_matching : undefined,
      followUpPercentage: typeof s.follow_up_percentage === "number" ? s.follow_up_percentage : undefined,
      unsubscribeText: typeof s.unsubscribe_text === "string" ? s.unsubscribe_text : undefined,
    }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
  }
}
