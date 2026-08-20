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
export type TwoFactorUser = { role?: string; twoFactorEnabled?: unknown };

/** What an account gets when it has never expressed a preference. */
export function defaultTwoFactor(role: string | undefined): boolean {
  return (role || "") !== "client";
}

export function twoFactorEnabled(user: TwoFactorUser | null | undefined): boolean {
  if (!user) return false;
  if (typeof user.twoFactorEnabled === "boolean") return user.twoFactorEnabled;
  return defaultTwoFactor(user.role);
}
