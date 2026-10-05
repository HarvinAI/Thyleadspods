export type ProviderPreset = {
  label: string;
  smtpHost: string;
  smtpPort: number;
  smtpPortType: "TLS" | "SSL";
  imapHost: string;
  imapPort: number;
  needsAppPassword?: boolean;
  help?: string;
};

const GOOGLE: ProviderPreset = {
  label: "Google Workspace / Gmail",
  smtpHost: "smtp.gmail.com", smtpPort: 587, smtpPortType: "TLS",
  imapHost: "imap.gmail.com", imapPort: 993,
  needsAppPassword: true,
  help: "Google rejects your normal password here. Create an App Password in your Google Account → Security → 2-Step Verification → App passwords, and paste that.",
};

const MICROSOFT: ProviderPreset = {
  label: "Microsoft 365 / Outlook",
  smtpHost: "smtp.office365.com", smtpPort: 587, smtpPortType: "TLS",
  imapHost: "outlook.office365.com", imapPort: 993,
  needsAppPassword: true,
  help: "If the account has multi-factor sign-in, Microsoft needs an App Password rather than the normal one.",
};

const BY_DOMAIN: Record<string, ProviderPreset> = {
  "gmail.com": GOOGLE,
  "googlemail.com": GOOGLE,
  "outlook.com": MICROSOFT,
  "hotmail.com": MICROSOFT,
  "live.com": MICROSOFT,
  "office365.com": MICROSOFT,
  "zoho.com": {
    label: "Zoho Mail",
    smtpHost: "smtp.zoho.com", smtpPort: 587, smtpPortType: "TLS",
    imapHost: "imap.zoho.com", imapPort: 993,
  },
  "yahoo.com": {
    label: "Yahoo Mail",
    smtpHost: "smtp.mail.yahoo.com", smtpPort: 587, smtpPortType: "TLS",
    imapHost: "imap.mail.yahoo.com", imapPort: 993,
    needsAppPassword: true,
  },
};

export const GENERIC_PRESET: ProviderPreset = {
  label: "Other provider",
  smtpHost: "", smtpPort: 587, smtpPortType: "TLS",
  imapHost: "", imapPort: 993,
};

export function presetForEmail(email: string): ProviderPreset {
  const domain = String(email || "").trim().toLowerCase().split("@")[1] || "";
  if (!domain) return GENERIC_PRESET;
  if (BY_DOMAIN[domain]) return BY_DOMAIN[domain];
  return { ...GENERIC_PRESET, smtpHost: `smtp.${domain}`, imapHost: `imap.${domain}` };
}
