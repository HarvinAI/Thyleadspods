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

function back(msg: string, ok: boolean, returnTo = "/"): NextResponse {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  const path = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
  const url = `${base}${path}?mailbox=${ok ? "connected" : "failed"}&detail=${encodeURIComponent(msg)}`;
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
  const pending = await OtpModel.findOneAndDelete({ token: state, type: "mailbox-oauth" }).lean<{
    email?: string; expiresAt?: Date; meta?: string;
  } | null>();
  if (!pending) return back("That sign-in has expired. Start again from Mailboxes.", false);
  if (!pending.expiresAt || new Date(pending.expiresAt).getTime() <= Date.now()) {
    return back("That sign-in has expired. Start again from Mailboxes.", false);
  }

  let meta: { actor?: string; owner?: string; companyId?: string; fromEmail?: string; fromName?: string; adminConsent?: boolean; tenant?: string; inboxOnly?: boolean; returnTo?: string } = {};
  try { meta = JSON.parse(pending.meta || "{}"); } catch {  }
  const companyId = String(meta.companyId || "");
  const returnTo = meta.inboxOnly ? String(meta.returnTo || "/") : "/";

  if (meta.adminConsent) {
    try {
      await exchangeCode(p, code);
    } catch (e) {
      return back(e instanceof Error ? e.message : "Approval did not complete.", false);
    }
    return back(`${meta.tenant || "Your organisation"} has approved sending. Mailboxes in it can now be connected.`, true);
  }

  const fromEmail = String(meta.fromEmail || pending.email || "").toLowerCase();
  if (!companyId || !fromEmail) return back("That sign-in is missing its mailbox.", false, returnTo);

  let grant;
  try {
    grant = await exchangeCode(p, code);
  } catch (e) {
    return back(e instanceof Error ? e.message : "Could not complete sign-in.", false, returnTo);
  }

  if (grant.accountEmail && grant.accountEmail !== fromEmail) {
    return back(
      `You signed in as ${grant.accountEmail} but were attaching ${fromEmail}. Sign in with the same address.`,
      false,
      returnTo,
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
        ownerEmail: String(meta.owner || meta.actor || "").toLowerCase(),
        fromName: String(meta.fromName || ""),
        addedBy: String(meta.actor || "").toLowerCase(),
      },
    },
    { upsert: true },
  );

  if (meta.inboxOnly) return back(`${fromEmail} is connected. Your inbox will load in a moment.`, true, returnTo);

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
