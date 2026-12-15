import type { User } from "@/lib/auth-context";

export const PAYROLL_TAB = "payroll";

export function canUsePayroll(user: Pick<User, "role" | "accessTabs" | "accountType"> | null | undefined): boolean {
  if (!user || user.accountType === "enterprise") return false;
  if (Array.isArray(user.accessTabs)) return user.accessTabs.includes(PAYROLL_TAB);
  return user.role === "superadmin";
}
