import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import type { MailboxLookup } from "./server";
import type { MailProvider } from "./providers";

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
    upstreamEmail: m.oauthAccountEmail || m.fromEmail || String(username),
  };
};
