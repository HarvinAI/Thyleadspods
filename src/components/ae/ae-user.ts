export function isAeUser(user: { accountType?: string; entRole?: string } | null | undefined): boolean {
  return !!user && user.accountType === "enterprise" && user.entRole === "ae";
}
