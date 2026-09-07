/**
 * Where the sending platform should be told to find us.
 *
 * Deliberately separate from the ports the relay BINDS to. The relay may listen on 2587
 * inside a container while the world reaches it on 587 through a load balancer, and the
 * platform must be given the public pair — getting this wrong produces a mailbox that
 * verifies from our network and fails from theirs.
 */

export function relayEndpoints(): { host: string; smtpPort: number; imapPort: number } {
  return {
    host: (process.env.MAIL_RELAY_PUBLIC_HOST || "").trim(),
    smtpPort: Number(process.env.MAIL_RELAY_PUBLIC_SMTP_PORT || 587),
    imapPort: Number(process.env.MAIL_RELAY_PUBLIC_IMAP_PORT || 993),
  };
}

/**
 * Whether a mailbox connected by consent could actually send.
 *
 * Checked before consent is even offered. Letting someone grant access to their mail and
 * only then discovering there is nowhere to route it is the worst order to do this in:
 * the permission is real, the mailbox is not, and the person has no way to tell.
 */
export function relayConfigured(): boolean {
  return !!relayEndpoints().host && !!(process.env.MAIL_RELAY_KEY || "").trim();
}
