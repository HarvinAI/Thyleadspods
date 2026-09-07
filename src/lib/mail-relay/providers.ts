/**
 * What each mail provider needs in order to be spoken to on the SDR's behalf.
 *
 * Kept in one table because the relay, the consent flow and the mailbox record all have to
 * agree on the same four things — where to send someone to grant access, what to ask for,
 * where to redeem the grant, and which servers the grant is good against. Splitting those
 * across the modules that happen to use them is how a scope ends up requested but not
 * granted, and the failure only shows at send time.
 */

export type MailProvider = "microsoft" | "google";

export type ProviderSpec = {
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  /**
   * Scopes.
   *
   * Mail scopes are NOT Graph scopes: sending over SMTP needs the outlook.office.com
   * audience, and asking for the Graph equivalents yields a token the mail servers reject.
   * offline_access is what makes the grant long-lived, and is the whole reason a
   * confidential client is required — see clientSecretEnv.
   */
  scopes: string[];
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
  clientIdEnv: string;
  clientSecretEnv: string;
  /** Where the provider sends the SDR back to; must match the app registration exactly. */
  callbackPath: string;
};

export const PROVIDERS: Record<MailProvider, ProviderSpec> = {
  microsoft: {
    label: "Microsoft",
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scopes: [
      "offline_access",
      "https://outlook.office.com/SMTP.Send",
      "https://outlook.office.com/IMAP.AccessAsUser.All",
      // Only to read back which account actually consented, so the mailbox is recorded
      // under the address the provider agrees it is rather than the one that was typed.
      "openid",
      "email",
      "profile",
    ],
    smtpHost: "smtp.office365.com",
    smtpPort: 587,
    imapHost: "outlook.office365.com",
    imapPort: 993,
    clientIdEnv: "MAILBOX_MICROSOFT_CLIENT_ID",
    clientSecretEnv: "MAILBOX_MICROSOFT_CLIENT_SECRET",
    callbackPath: "/api/enterprise/mailboxes/oauth/microsoft/callback",
  },
  google: {
    label: "Google",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    // A restricted scope: production use needs Google's CASA assessment. Declared here so
    // the shape is ready, but the consent flow refuses to start until the app is verified.
    scopes: ["https://mail.google.com/", "openid", "email", "profile"],
    smtpHost: "smtp.gmail.com",
    smtpPort: 587,
    imapHost: "imap.gmail.com",
    imapPort: 993,
    clientIdEnv: "MAILBOX_GOOGLE_CLIENT_ID",
    clientSecretEnv: "MAILBOX_GOOGLE_CLIENT_SECRET",
    callbackPath: "/api/enterprise/mailboxes/oauth/google/callback",
  },
};

export function providerReady(p: MailProvider): boolean {
  const spec = PROVIDERS[p];
  return !!(process.env[spec.clientIdEnv] || "").trim() && !!(process.env[spec.clientSecretEnv] || "").trim();
}

/** Which providers this deployment can actually offer, so the UI never shows a dead button. */
export function readyProviders(): MailProvider[] {
  return (Object.keys(PROVIDERS) as MailProvider[]).filter(providerReady);
}
