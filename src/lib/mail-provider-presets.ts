/**
 * Server settings for the providers people actually use, keyed by the address's domain.
 *
 * The platform needs smtp/imap host and port to send, and nobody knows those off the top of
 * their head — asking for five fields is how a two-minute task becomes a support ticket.
 * Recognise the domain and the person is left with the one thing only they can supply:
 * the password. An unrecognised domain still gets the full form, pre-filled with the
 * commonest ports rather than blank.
 */
export type ProviderPreset = {
  label: string;
  smtpHost: string;
  smtpPort: number;
  smtpPortType: "TLS" | "SSL";
  imapHost: string;
  imapPort: number;
  /** Providers that refuse a normal password and want a generated one instead. */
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

/** Anything we do not recognise: the usual submission/IMAPS ports, left editable. */
export const GENERIC_PRESET: ProviderPreset = {
  label: "Other provider",
  smtpHost: "", smtpPort: 587, smtpPortType: "TLS",
  imapHost: "", imapPort: 993,
};

export function presetForEmail(email: string): ProviderPreset {
  const domain = String(email || "").trim().toLowerCase().split("@")[1] || "";
  if (!domain) return GENERIC_PRESET;
  if (BY_DOMAIN[domain]) return BY_DOMAIN[domain];
  // A company on Workspace or 365 uses its own domain, and its MX record says which — but
  // that is a server-side lookup. The common convention is a good default and stays editable.
  return { ...GENERIC_PRESET, smtpHost: `smtp.${domain}`, imapHost: `imap.${domain}` };
}
