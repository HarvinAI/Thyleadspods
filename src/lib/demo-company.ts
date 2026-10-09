export const DEMO_COMPANY = "ent_demo";

export function isDemoCompanyId(companyId: string | null | undefined): boolean {
  return String(companyId || "") === DEMO_COMPANY;
}

export function isDemoCompanyUser(user: { companyId?: string | null } | null | undefined): boolean {
  return isDemoCompanyId(user?.companyId);
}
