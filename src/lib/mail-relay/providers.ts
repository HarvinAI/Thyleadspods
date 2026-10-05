
export type MailProvider = "microsoft" | "google";

export type ProviderSpec = {
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
  clientIdEnv: string;
  clientSecretEnv: string;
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

export function readyProviders(): MailProvider[] {
  return (Object.keys(PROVIDERS) as MailProvider[]).filter(providerReady);
}
