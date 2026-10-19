import { sdrViewFor } from "@/lib/enterprise/sdr-view";

export function isSdrUser(user: { accountType?: string; entRole?: string; email?: string } | null | undefined): boolean {
  if (!user || user.accountType !== "enterprise") return false;
  if (user.entRole === "sdr") return true;
  return (user.entRole === "ent_admin" || user.entRole === "ae") && !!sdrViewFor(user.email);
}
