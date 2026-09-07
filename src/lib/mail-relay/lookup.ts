import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import type { MailboxLookup } from "./server";
import type { MailProvider } from "./providers";

/**
 * Who the relay will let in.
 *
 * Only mailboxes that were connected by consent and have somewhere to send. An "smtp"
 * mailbox has no business here — the platform holds its real credentials and talks to the
 * provider directly, so a relay login for one means either a stale record or somebody
 * probing, and both should be refused identically.
 */
export const dbLookup: MailboxLookup = async (username) => {
  await connectDB();
  const m = await EnterpriseMailbox.findOne({
    fromEmail: String(username || "").toLowerCase().trim(),
    authType: { $in: ["microsoft", "google"] },
  })
    .select("_id authType oauthRefreshToken relaySecret fromEmail oauthAccountEmail")
    .lean<{
      _id: unknown;
      authType?: string;
      oauthRefreshToken?: string;
      relaySecret?: string;
      fromEmail?: string;
      oauthAccountEmail?: string;
    } | null>();

  if (!m || !m.oauthRefreshToken || !m.relaySecret) return null;

  return {
    id: String(m._id),
    provider: m.authType as MailProvider,
    sealedRefreshToken: m.oauthRefreshToken,
    relaySecret: m.relaySecret,
    // The provider's own spelling of the account wins: XOAUTH2 is validated against the
    // account the token was issued for, and an alias would be rejected upstream.
    upstreamEmail: m.oauthAccountEmail || m.fromEmail || String(username),
  };
};
