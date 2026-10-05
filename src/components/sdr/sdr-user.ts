export function isSdrUser(user: { accountType?: string; entRole?: string } | null | undefined): boolean {
  return !!user && user.accountType === "enterprise" && user.entRole === "sdr";
}
