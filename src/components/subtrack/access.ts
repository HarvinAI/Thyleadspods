import type { User } from "@/lib/auth-context";

export const SUBTRACK_TAB = "subscriptions";

export function canUseSubtrack(user: Pick<User, "role" | "accessTabs" | "accountType"> | null | undefined): boolean {
  if (!user || user.accountType === "enterprise") return false;
  if (Array.isArray(user.accessTabs)) return user.accessTabs.includes(SUBTRACK_TAB);
  return user.role === "superadmin";
}
