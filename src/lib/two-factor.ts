export type TwoFactorUser = { role?: string; accountType?: string; twoFactorEnabled?: unknown };

export function defaultTwoFactor(user: TwoFactorUser | string | undefined): boolean {
  if (typeof user === "string" || user === undefined) return (user || "") !== "client";
  if (user.accountType === "enterprise") return false;
  return (user.role || "") !== "client";
}

export function twoFactorEnabled(user: TwoFactorUser | null | undefined): boolean {
  if (!user) return false;
  if (typeof user.twoFactorEnabled === "boolean") return user.twoFactorEnabled;
  return defaultTwoFactor(user);
}
