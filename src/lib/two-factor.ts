/**
 * Whether a sign-in has to clear a second factor.
 *
 * Two-step verification used to be hard-wired: every staff account got an emailed code on
 * every sign-in and every client account got none, with no way to change either. Making it
 * a preference means the stored value has to be read carefully — `twoFactorEnabled` is
 * absent on every account that predates this, and reading absent as `false` would silently
 * switch two-step verification OFF for the entire team the moment it shipped.
 *
 * So absence means "whatever this account got before": on for staff, off for clients.
 * Nobody's security changes until they change it themselves.
 */
export type TwoFactorUser = { role?: string; accountType?: string; twoFactorEnabled?: unknown };

/**
 * What an account gets when it has never expressed a preference.
 *
 * The rule was written when an account was either ours or a client's: staff get a code,
 * clients do not. An enterprise member is neither — they are a customer's own employee,
 * and they arrive carrying the agency role "pod" purely so that signing up never implies
 * standing on our side. Read through the old rule that made every one of them staff, and
 * defaulted them all to a code we cannot promise to deliver.
 *
 * That is the part which makes this a correctness question and not only a policy one:
 * the code goes to whatever address invited them, an SMTP relay accepts it long before
 * anyone discovers the domain does not resolve, and the sign-in screen says "OTP sent to
 * your email" either way. A default nobody chose should not be able to lock a person out
 * of an account they just set a password on, with no way back.
 *
 * So enterprise accounts start off, like the customers they are, and anyone who wants the
 * code can switch it on in Settings — the toggle already exists and is honoured above
 * this default.
 */
export function defaultTwoFactor(user: TwoFactorUser | string | undefined): boolean {
  // Kept accepting a bare role so existing callers do not change meaning silently.
  if (typeof user === "string" || user === undefined) return (user || "") !== "client";
  if (user.accountType === "enterprise") return false;
  return (user.role || "") !== "client";
}

export function twoFactorEnabled(user: TwoFactorUser | null | undefined): boolean {
  if (!user) return false;
  if (typeof user.twoFactorEnabled === "boolean") return user.twoFactorEnabled;
  return defaultTwoFactor(user);
}
