import type { SmartleadEmailAccount } from "@/lib/smartlead";

export type MailboxIssue = { code: string; label: string; severity: "error" | "warn" | "ban"; detail?: string };

export type BanInfo = { banned: boolean; provider: "google" | "microsoft" | "other" | null; reason: string };

export type WarmupInfo = {
  status: string;
  dailySent: number;
  totalSent: number;
  totalSpam: number;
  reputation: string;
  targetPerDay: number;
  dailyRampup: number;
  startDate: string | null;
  daysActive: number | null;
  estimatedCompletion: string | null;
  daysRemaining: number | null;
  progressPct: number;
  isComplete: boolean;
};

const GOOGLE_HOST_HINTS = ["gmail", "google", "googlemail", "gws", "workspace"];
const MICROSOFT_HOST_HINTS = ["outlook", "office365", "office", "microsoft", "hotmail", "live.com"];

// A ban is the provider terminating the mailbox. Everything else — a lapsed token, an
// off warmup, a daily cap — is recoverable and belongs under "needs attention"; lumping
// them together told operators a working mailbox had been banned.
const BLOCKED_LIKE_STATUSES = new Set([
  "banned", "blocked", "suspended", "rejected", "disabled", "deactivated", "terminated",
]);

const RECOVERABLE_STATUSES = new Set([
  "failed", "error", "errored", "inactive", "disconnected",
  "auth_failed", "auth-failed", "authfailed",
  "limit_reached", "limit-reached", "exhausted",
  "expired", "token_expired", "token-expired",
]);

/**
 * Warmup states that mean somebody switched it off, not that a provider acted.
 *
 * Held apart from BLOCKED_LIKE_STATUSES because the same word means two different things
 * depending on which field it is on: an ACCOUNT that is inactive has a problem, while
 * warmup that is inactive is the ordinary condition of a mailbox that finished warming or
 * was never put on it. Reading both from one list filed 32 working mailboxes under
 * "banned by provider" — a ban nobody issued — on the screen used to decide which
 * mailboxes are safe to send from.
 *
 * They are still worth seeing, so buildIssues raises them as a warning instead. Not a ban,
 * not invisible.
 */
const WARMUP_OFF_STATUSES = new Set([
  "inactive", "disabled", "deactivated", "paused", "off", "stopped",
]);

const ATTENTION_STATUSES = new Set([
  "warning", "attention", "needs_attention", "needs-attention", "needsattention",
  ...RECOVERABLE_STATUSES,
]);

const BAN_PATTERNS: { re: RegExp; provider: "google" | "microsoft" | "other"; reason: string }[] = [
  { re: /5\.7\.[0-9]+|account.*(disabled|suspend|terminat|block|banned)/i, provider: "google", reason: "Account disabled / suspended" },
  { re: /web\s*login\s*required|less\s*secure|application-specific\s*password/i, provider: "google", reason: "Google requires web login / app password" },
  { re: /534[\s-]5\.7\.9|534[\s-]5\.7\.14/i, provider: "google", reason: "Google blocked sign-in (5.7.9/5.7.14)" },
  { re: /535[\s-]5\.7\.8|535[\s-]5\.7\.3|invalid credentials|authentication\s*fail/i, provider: "other", reason: "Authentication failed" },
  { re: /unusual\s*activity|sign[- ]?in.*block|security\s*alert/i, provider: "google", reason: "Suspicious activity block" },
  { re: /mailbox.*(full|over\s*quota)|quota\s*exceeded/i, provider: "other", reason: "Mailbox over quota" },
];

/** Lapsed OAuth/MFA grant: the mailbox is healthy, its authorization is not. */
const RECONNECT_RE = /disconnect|reconnect|reauth|re-auth|reauthorize|token.*expir|AADSTS\d+|interaction_required|invalid_grant/i;

export function classifyProvider(host: string): "google" | "microsoft" | "other" {
  const h = (host || "").toLowerCase();
  if (GOOGLE_HOST_HINTS.some((t) => h.includes(t))) return "google";
  if (MICROSOFT_HOST_HINTS.some((t) => h.includes(t))) return "microsoft";
  return "other";
}

function truthy(v: unknown): boolean {
  if (v === true) return true;
  if (v === false) return false;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (s === "true" || s === "1" || s === "yes") return true;
    if (s === "false" || s === "0" || s === "no" || s === "") return false;
  }
  if (typeof v === "number") return v !== 0;
  return !!v;
}

function isExplicitFalse(v: unknown): boolean {
  if (v === false) return true;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    return s === "false" || s === "0" || s === "no";
  }
  if (typeof v === "number") return v === 0;
  return false;
}

/** Smartlead returns *_failure_error; accept the *_reason spelling too. */
export function smtpFailure(a: SmartleadEmailAccount): string {
  return String(a.smtp_failure_error || a.smtp_failure_reason || "").trim();
}
export function imapFailure(a: SmartleadEmailAccount): string {
  return String(a.imap_failure_error || a.imap_failure_reason || "").trim();
}

function smtpOk(a: SmartleadEmailAccount): boolean {
  if (isExplicitFalse(a.is_smtp_success)) return false;
  if (smtpFailure(a)) return false;
  return truthy(a.is_smtp_success);
}

function imapOk(a: SmartleadEmailAccount): boolean {
  if (isExplicitFalse(a.is_imap_success)) return false;
  if (imapFailure(a)) return false;
  return truthy(a.is_imap_success);
}

export function getConnectionFlags(a: SmartleadEmailAccount): { smtpOk: boolean; imapOk: boolean } {
  return { smtpOk: smtpOk(a), imapOk: imapOk(a) };
}

function summarizeReason(raw: string): string {
  const cleaned = String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= 160) return cleaned;
  return cleaned.slice(0, 157) + "…";
}

export function detectBan(a: SmartleadEmailAccount): BanInfo {
  const providerHint = classifyProvider(a.smtp_host || a.from_email || "");
  const issueRaw = (a.mailbox_issue || "").toString().trim();
  const statusRaw = (a.status || "").toString().trim().toLowerCase();
  const w = (a.warmup_details || {}) as { status?: string; blocked_reason?: string };
  const wStatusRaw = (w.status || "").toString().trim().toLowerCase();
  const wBlockedReason = summarizeReason(String(w.blocked_reason || ""));

  // Helper: choose the most informative reason available.
  const bestReason = (fallback: string) => wBlockedReason || issueRaw || fallback;

  // A lapsed grant is recoverable no matter which field it surfaces in — warmup's
  // blocked_reason, the mailbox_issue text, or the SMTP/IMAP error. Check that before
  // any ban branch, or the same token error reads as a ban from one field and a
  // reconnect from another.
  const anyReason = `${wBlockedReason} ${issueRaw} ${smtpFailure(a)} ${imapFailure(a)}`.trim();
  if (anyReason && RECONNECT_RE.test(anyReason) && !truthy(a.is_banned) && !truthy(a.is_blocked)) {
    return { banned: false, provider: null, reason: "" };
  }

  if (truthy(a.is_banned)) return { banned: true, provider: providerHint, reason: bestReason("Flagged as banned by the sending platform") };
  if (truthy(a.is_blocked)) return { banned: true, provider: providerHint, reason: bestReason("Flagged as blocked by the sending platform") };
  if (statusRaw && BLOCKED_LIKE_STATUSES.has(statusRaw)) {
    return { banned: true, provider: providerHint, reason: bestReason(`Status: ${statusRaw}`) };
  }
  // Warmup merely being off is not a ban — see WARMUP_OFF_STATUSES. A warmup that is
  // blocked, failed or suspended still is, and falls through to the branches below.
  if (wStatusRaw && !WARMUP_OFF_STATUSES.has(wStatusRaw) && BLOCKED_LIKE_STATUSES.has(wStatusRaw)) {
    return { banned: true, provider: providerHint, reason: bestReason(`Warmup ${wStatusRaw}`) };
  }
  if (wBlockedReason) {
    return { banned: true, provider: providerHint, reason: `Warmup blocked: ${wBlockedReason}` };
  }
  if (issueRaw) {
    return { banned: true, provider: providerHint, reason: `Mailbox issue: ${issueRaw}` };
  }
  const combined = `${smtpFailure(a)} ${imapFailure(a)}`.trim();
  if (combined) {
    for (const p of BAN_PATTERNS) {
      if (p.re.test(combined)) {
        return { banned: true, provider: p.provider === "other" ? providerHint : p.provider, reason: p.reason };
      }
    }
  }
  return { banned: false, provider: null, reason: "" };
}

export function buildIssues(a: SmartleadEmailAccount, w: WarmupInfo, ban: BanInfo): MailboxIssue[] {
  const issues: MailboxIssue[] = [];
  const flags = getConnectionFlags(a);
  if (ban.banned) {
    const providerLabel = ban.provider === "google" ? "Google" : ban.provider === "microsoft" ? "Microsoft" : "Provider";
    issues.push({ code: "banned", label: `Banned by ${providerLabel}`, severity: "ban", detail: ban.reason });
  }
  const failure = `${smtpFailure(a)} ${imapFailure(a)}`.trim();
  if (failure && RECONNECT_RE.test(failure)) {
    issues.push({ code: "reconnect", label: "Needs reconnect", severity: "error", detail: summarizeReason(failure) });
  }
  if (!flags.smtpOk) issues.push({ code: "smtp", label: "SMTP failing", severity: "error", detail: summarizeReason(smtpFailure(a)) || undefined });
  if (!flags.imapOk) issues.push({ code: "imap", label: "IMAP failing", severity: "error", detail: summarizeReason(imapFailure(a)) || undefined });

  const statusRaw = (a.status || "").toString().trim().toLowerCase();
  const wStatusRaw = (a.warmup_details?.status || "").toString().trim().toLowerCase();
  if (!ban.banned && statusRaw && ATTENTION_STATUSES.has(statusRaw)) {
    issues.push({ code: "needs_attention", label: `Mailbox status: ${statusRaw}`, severity: "warn", detail: String(a.mailbox_issue || "") || undefined });
  }
  if (!ban.banned && wStatusRaw && ATTENTION_STATUSES.has(wStatusRaw)) {
    issues.push({ code: "warmup_attention", label: `Warmup ${wStatusRaw}`, severity: "warn" });
  }

  const s = w.status.toLowerCase();
  // "inactive" belongs here too. It used to be read as a ban, and dropping it from that
  // path without adding it here would have swung those mailboxes to looking perfectly
  // healthy — the opposite error, and the harder one to notice.
  if (WARMUP_OFF_STATUSES.has(s)) issues.push({ code: "warmup_paused", label: `Warmup ${s}`, severity: "warn" });
  const repNum = Number(w.reputation);
  if (Number.isFinite(repNum) && repNum > 0 && repNum < 80) issues.push({ code: "warmup_reputation", label: `Low warmup reputation (${repNum}%)`, severity: "warn" });
  if (w.totalSpam > 0 && w.totalSent > 0) {
    const spamPct = (w.totalSpam / w.totalSent) * 100;
    if (spamPct >= 5) issues.push({ code: "warmup_spam", label: `Warmup spam rate ${spamPct.toFixed(1)}%`, severity: "warn" });
  }
  return issues;
}
