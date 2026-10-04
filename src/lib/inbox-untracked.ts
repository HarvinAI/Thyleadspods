export const UNTRACKED_SENDER_PATTERN =
  "(^|[\\s<\"'])(no-?reply|noreply|do-?not-?reply|donotreply|donotrespond|mailer-?daemon|mail-?daemon|maildaemon|postmaster|bounce[sd]?|delivery|deliver|notifications?|notify|complaints?|support|helpdesk|help-?desk|tickets?|ticketing|desk|feedback|automated|auto-?reply|autoresponder|autoresponse|mailer|abuse|unsubscribe|newsletter|marketing|billing)@";

const RE = new RegExp(UNTRACKED_SENDER_PATTERN, "i");

export function isUntrackedSender(value: string | null | undefined): boolean {
  return !!value && RE.test(String(value));
}
