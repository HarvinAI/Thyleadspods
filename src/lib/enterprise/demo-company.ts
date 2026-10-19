export const DEMO_COMPANY = "ent_demo";

export const DEMO_LOGINS = ["akash@skymiq.com"];

export function isDemoCompanyId(companyId: string | null | undefined): boolean {
  return String(companyId || "") === DEMO_COMPANY;
}

export function isDemoLogin(email: string | null | undefined): boolean {
  return DEMO_LOGINS.includes(String(email || "").trim().toLowerCase());
}

export function isDemoCompanyUser(user: { companyId?: string | null; email?: string | null } | null | undefined): boolean {
  return isDemoCompanyId(user?.companyId) || isDemoLogin(user?.email);
}

export function isDemoIdentity(me: { companyId?: string | null; actor?: string | null } | null | undefined): boolean {
  return isDemoCompanyId(me?.companyId) || isDemoLogin(me?.actor);
}
