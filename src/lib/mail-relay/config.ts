
export function relayEndpoints(): { host: string; smtpPort: number; imapPort: number } {
  return {
    host: (process.env.MAIL_RELAY_PUBLIC_HOST || "").trim(),
    smtpPort: Number(process.env.MAIL_RELAY_PUBLIC_SMTP_PORT || 587),
    imapPort: Number(process.env.MAIL_RELAY_PUBLIC_IMAP_PORT || 993),
  };
}

export function relayConfigured(): boolean {
  return !!relayEndpoints().host && !!(process.env.MAIL_RELAY_KEY || "").trim();
}
