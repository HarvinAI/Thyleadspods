import { NextRequest, NextResponse } from "next/server";
import { setCampaignEmailAccounts, fetchCampaignEmailAccounts } from "@/lib/smartlead";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { persistMailboxes } from "@/lib/execution/spec-writer";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const accounts = await fetchCampaignEmailAccounts(id);
    return NextResponse.json({ accounts });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error", accounts: [] }, { status: 502 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = (body.actor as string) || "";
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const ids = Array.isArray(body.email_account_ids) ? body.email_account_ids.map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n)) : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: "email_account_ids required" }, { status: 400 });
  }
  try {
    // Replace the campaign's senders with EXACTLY this set (adds newly selected,
    // removes deselected) so changing the sender actually takes effect instead of
    // keeping the previous account.
    const result = await setCampaignEmailAccounts(id, ids);
    // Store the senders in Harvin as EMAIL ADDRESSES. The provider's numeric account ids
    // are meaningless anywhere else, so a campaign recorded by id could never be rebuilt.
    const attached = await fetchCampaignEmailAccounts(id).catch(() => []);
    const emails = attached
      .filter((a) => ids.includes(Number((a as { id?: number }).id)))
      .map((a) => String(a.from_email || ""))
      .filter(Boolean);
    if (emails.length) await persistMailboxes(id, emails).catch(() => undefined);
    return NextResponse.json({ ok: true, assigned: ids, added: result.added, removed: result.removed });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
  }
}
