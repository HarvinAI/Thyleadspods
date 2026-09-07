import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import OtpModel from "@/lib/models/otp";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import { exchangeCode } from "@/lib/mail-relay/tokens";
import { seal, newRelaySecret } from "@/lib/mail-relay/secrets";
import { PROVIDERS, type MailProvider } from "@/lib/mail-relay/providers";
import { relayEndpoints, relayConfigured } from "@/lib/mail-relay/config";
import { saveEmailAccountToSmartlead } from "@/lib/smartlead";

export const dynamic = "force-dynamic";

/** Land the SDR back on the mailboxes screen with a message rather than raw JSON. */
function back(msg: string, ok: boolean): NextResponse {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  const url = `${base}/?mailbox=${ok ? "connected" : "failed"}&detail=${encodeURIComponent(msg)}`;
  return NextResponse.redirect(url, 302);
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const p = provider as MailProvider;
  if (!PROVIDERS[p]) return back("Unknown provider", false);

  const code = req.nextUrl.searchParams.get("code") || "";
  const state = req.nextUrl.searchParams.get("state") || "";
  const denied = req.nextUrl.searchParams.get("error_description") || req.nextUrl.searchParams.get("error") || "";
  if (denied) return back(denied, false);
  if (!code || !state) return back("The provider did not return a grant.", false);

  await connectDB();
  // Single use: consume the pending consent before doing anything with it, so a replayed
  // callback cannot attach the mailbox twice or race a second attach.
  const pending = await OtpModel.findOneAndDelete({ token: state, type: "mailbox-oauth" }).lean<{
    email?: string; expiresAt?: Date; meta?: string;
  } | null>();
  if (!pending) return back("That sign-in has expired. Start again from Mailboxes.", false);
  if (!pending.expiresAt || new Date(pending.expiresAt).getTime() <= Date.now()) {
    return back("That sign-in has expired. Start again from Mailboxes.", false);
  }

  let meta: { actor?: string; companyId?: string; fromEmail?: string; fromName?: string; adminConsent?: boolean; tenant?: string } = {};
  try { meta = JSON.parse(pending.meta || "{}"); } catch { /* falls through to the guard below */ }
  const companyId = String(meta.companyId || "");

  /**
   * Org-wide approval: nothing is attached, the point was the consent itself.
   *
   * The code is still redeemed rather than discarded, because a code that redeems is the
   * only proof the grant actually landed — the consent screen looking right is not the
   * same as it having worked. The tokens are then dropped: this trip authorised the app
   * for the tenant, it did not claim anybody's mailbox.
   */
  if (meta.adminConsent) {
    try {
      await exchangeCode(p, code);
    } catch (e) {
      return back(e instanceof Error ? e.message : "Approval did not complete.", false);
    }
    return back(`${meta.tenant || "Your organisation"} has approved sending. Mailboxes in it can now be connected.`, true);
  }

  const fromEmail = String(meta.fromEmail || pending.email || "").toLowerCase();
  if (!companyId || !fromEmail) return back("That sign-in is missing its mailbox.", false);

  let grant;
  try {
    grant = await exchangeCode(p, code);
  } catch (e) {
    return back(e instanceof Error ? e.message : "Could not complete sign-in.", false);
  }

  /**
   * The account that consented must be the account being attached.
   *
   * Without this, an SDR could type a colleague's address, sign in as themselves, and end
   * up with a mailbox record whose token belongs to somebody else — it would send, but as
   * the wrong person.
   */
  if (grant.accountEmail && grant.accountEmail !== fromEmail) {
    return back(
      `You signed in as ${grant.accountEmail} but were attaching ${fromEmail}. Sign in with the same address.`,
      false,
    );
  }

  const relaySecret = newRelaySecret();
  await EnterpriseMailbox.updateOne(
    { companyId, fromEmail },
    {
      $set: {
        authType: p,
        oauthRefreshToken: seal(grant.refreshToken),
        oauthScope: grant.scope,
        oauthAccountEmail: grant.accountEmail || fromEmail,
        oauthConnectedAt: new Date(),
        relaySecret,
        verifiedAt: new Date(),
        platformError: "",
      },
      $setOnInsert: {
        ownerEmail: String(meta.actor || "").toLowerCase(),
        fromName: String(meta.fromName || ""),
        addedBy: String(meta.actor || "").toLowerCase(),
      },
    },
    { upsert: true },
  );

  /**
   * Hand the mailbox to the sending platform pointed at us.
   *
   * This is the whole trick: the platform is given our relay's hostname and a secret it
   * has never seen anywhere else, so it can carry on doing warmup, bounce handling and
   * reply detection against what looks to it like an ordinary mailbox — while the actual
   * credential stays here and is never anything it could leak.
   */
  if (!relayConfigured()) {
    return back(
      "Signed in successfully, but the sending relay is not configured on this server yet, so the mailbox cannot send.",
      false,
    );
  }
  const relay = relayEndpoints();
  try {
    const saved = await saveEmailAccountToSmartlead({
      fromEmail,
      fromName: String(meta.fromName || "") || fromEmail,
      username: fromEmail,
      password: relaySecret,
      smtpHost: relay.host,
      smtpPort: relay.smtpPort,
      imapHost: relay.host,
      imapPort: relay.imapPort,
    });
    await EnterpriseMailbox.updateOne(
      { companyId, fromEmail },
      saved.id
        ? { $set: { platformAccountId: saved.id, platformConnectedAt: new Date(), platformError: "", smtpHost: relay.host, smtpPort: relay.smtpPort, imapHost: relay.host, imapPort: relay.imapPort } }
        : { $set: { platformError: "The sending platform accepted the mailbox but returned no id." } },
    );
    if (!saved.id) return back("Signed in, but the sending platform returned no account id.", false);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The sending platform refused the mailbox.";
    await EnterpriseMailbox.updateOne({ companyId, fromEmail }, { $set: { platformError: msg } });
    return back(msg, false);
  }

  return back(`${fromEmail} is connected and ready to send.`, true);
}
