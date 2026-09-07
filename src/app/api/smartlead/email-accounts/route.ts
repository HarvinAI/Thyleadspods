import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchAllEmailAccounts } from "@/lib/smartlead";
import { enterpriseActor } from "@/lib/enterprise";
import { listMailboxes } from "@/lib/enterprise-mailboxes";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  /**
   * A company sends from its OWN addresses, never from ours.
   *
   * This route answered every caller with the whole agency pool, so an enterprise SDR
   * opening "Choose Sender Accounts" was shown 434 mailboxes belonging to our clients —
   * names, domains and addresses — and could have picked one to send from. Their senders
   * are the ones they attached and verified, and nothing else is theirs to offer.
   */
  const ent = await enterpriseActor(actor);
  if (ent) {
    const { rows } = await listMailboxes(actor);
    return NextResponse.json({
      // Only addresses the platform can actually sign in to. A verified-but-unconnected
      // one is an address we know they own and nothing more — offering it as a sender
      // would build a campaign that has no way to send.
      accounts: rows.filter((m) => m.connected && m.platformAccountId).map((m) => ({
        // The PLATFORM's id, because that is what assigning a sender to a campaign speaks.
        id: m.platformAccountId,
        from_email: m.fromEmail,
        from_name: m.fromName || m.fromEmail,
        is_smtp_success: true,
        is_imap_success: true,
      })),
      /**
       * The rest of their mailboxes, and why each one cannot send yet.
       *
       * Dropping these silently is what made "Choose Sender Accounts" read as empty to
       * someone who had just added five addresses: four had failed to register with the
       * sending platform, and the picker said only "no mailboxes match your search". An
       * address the user added is theirs and belongs on this list — shown, unpickable,
       * and carrying the reason, so the fix is obvious instead of invisible.
       */
      unavailable: rows.filter((m) => !(m.connected && m.platformAccountId)).map((m) => ({
        from_email: m.fromEmail,
        from_name: m.fromName || m.fromEmail,
        reason: m.platformError
          || "Not connected for sending yet — open Mailboxes and connect this address.",
      })),
      enterprise: true,
    });
  }

  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({ error: "SMARTLEAD_API_KEY missing on server", accounts: [] }, { status: 503 });
  }
  try {
    const accounts = await fetchAllEmailAccounts();
    return NextResponse.json({ accounts });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error", accounts: [] }, { status: 502 });
  }
}
