import { NextRequest, NextResponse } from "next/server";
import { getEmailProvider, listEmailProviders } from "@/lib/execution";
import { defaultProvider } from "@/lib/execution/active-provider";
import { canViewControlCenter } from "@/lib/execution/access";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { capabilitiesOf } from "@/lib/execution/capabilities";
import type { ProviderId } from "@/lib/execution/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Senders available on a platform, in Harvin's own vocabulary.
//
// The sender picker used to read Smartlead's account list directly, which quietly made
// the wizard vendor-specific: choosing a sender meant choosing a Smartlead account id.
// Here a sender is an email address with a health flag, whichever platform supplies it.

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const campaignId = req.nextUrl.searchParams.get("campaignId") || "";
  const permitted = (await canViewControlCenter(actor)) || (campaignId ? await canActorWriteCampaign(actor, campaignId) : false);
  if (!permitted) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const provider = (req.nextUrl.searchParams.get("provider") as ProviderId) || defaultProvider();
  const r = await getEmailProvider(provider).listMailboxes().catch((e) => ({
    ok: false as const, error: e instanceof Error ? e.message : "unreachable",
  }));

  if (!r.ok) {
    return NextResponse.json({
      ok: false,
      provider,
      error: "error" in r ? r.error : "could not read senders",
      providers: listEmailProviders().map((id) => ({ id, label: capabilitiesOf(id).label })),
      mailboxes: [],
    }, { status: 502 });
  }

  const rows = ("data" in r && r.data) || [];
  return NextResponse.json({
    ok: true,
    provider,
    providers: listEmailProviders().map((id) => ({ id, label: capabilitiesOf(id).label })),
    total: rows.length,
    healthy: rows.filter((m) => m.healthy).length,
    mailboxes: rows,
  });
}
