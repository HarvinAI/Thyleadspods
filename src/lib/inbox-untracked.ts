// A reply is "untracked" (Smartlead's sense) when it did not come from the real
// campaign lead but from an automated / system / support address — auto-responders,
// mailer-daemons, ticket bots, no-reply and support/complaints mailboxes. We key off
// the SENDER localpart only (not the message content), so a genuine out-of-office
// reply from the actual lead stays tracked in the normal inbox.
export const UNTRACKED_SENDER_PATTERN =
  "(^|[\\s<\"'])(no-?reply|noreply|do-?not-?reply|donotreply|donotrespond|mailer-?daemon|mail-?daemon|maildaemon|postmaster|bounce[sd]?|delivery|deliver|notifications?|notify|complaints?|support|helpdesk|help-?desk|tickets?|ticketing|desk|feedback|automated|auto-?reply|autoresponder|autoresponse|mailer|abuse|unsubscribe|newsletter|marketing|billing)@";

const RE = new RegExp(UNTRACKED_SENDER_PATTERN, "i");

export function isUntrackedSender(value: string | null | undefined): boolean {
  return !!value && RE.test(String(value));
}
