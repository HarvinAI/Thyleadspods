import { companyById, tabsForEnterpriseRole, asEnterpriseRole, type CompanyDoc } from "@/lib/enterprise/enterprise";
import { activeImpersonation } from "@/lib/tenancy";
import { resolveModules, type CompanyModules } from "@/lib/enterprise/modules";


export type PublicUser = {
  name: string;
  email: string;
  role: string;
  podId: string;
  projectId: string;
  avatarUrl: string;
  approverId: string;
  status: string;
  accessTabs: string[] | null;
  clientAccess: Record<string, string>;
  orgId: string;
  orgRole: string;
  canViewAllAttendance: boolean;

  accountType: "agency" | "enterprise";
  impersonating: boolean;
  companyId: string;
  entRole: "" | "ent_admin" | "sdr" | "ae";
  actingAs: string;
  company: { companyId: string; name: string; domain: string; logoUrl: string; modules: CompanyModules } | null;
};

export type UserDoc = {
  name?: string; email?: string; role?: string; podId?: string; projectId?: string;
  avatarUrl?: string; approverId?: string; status?: string;
  accessTabs?: unknown; clientAccess?: unknown;
  orgId?: string; orgRole?: string; canViewAllAttendance?: boolean;
  accountType?: string; companyId?: string; entRole?: string; accessTabsOverride?: unknown;
};

export async function publicUserPayload(doc: UserDoc): Promise<PublicUser> {
  let accountType: "agency" | "enterprise" = doc.accountType === "enterprise" ? "enterprise" : "agency";
  let companyId = doc.companyId || "";
  let entRole: PublicUser["entRole"] = (doc.entRole as PublicUser["entRole"]) || "";

  const acting = accountType === "enterprise" ? null : await activeImpersonation(doc.email || "").catch(() => null);
  const impersonating = !!acting;
  if (acting) {
    accountType = "enterprise";
    companyId = acting.companyId;
    entRole = acting.role;
  }

  let company: CompanyDoc | null = null;
  if (accountType === "enterprise" && companyId) {
    company = await companyById(companyId).catch(() => null);
  }
  return {
    name: doc.name || "",
    email: doc.email || "",
    role: doc.role || "pod",
    podId: doc.podId || "",
    projectId: doc.projectId || "",
    avatarUrl: doc.avatarUrl || "",
    approverId: doc.approverId || "",
    status: doc.status || "approved",
    accessTabs: accountType === "enterprise"
      ? (Array.isArray(doc.accessTabsOverride) && doc.accessTabsOverride.length > 0
        ? (doc.accessTabsOverride as string[])
        : tabsForEnterpriseRole(asEnterpriseRole(entRole)))
      : (Array.isArray(doc.accessTabs) ? (doc.accessTabs as string[]) : null),
    clientAccess: doc.clientAccess && typeof doc.clientAccess === "object" ? (doc.clientAccess as Record<string, string>) : {},
    orgId: doc.orgId || "",
    orgRole: doc.orgRole || "",
    canViewAllAttendance: !!doc.canViewAllAttendance,
    accountType,
    impersonating,
    actingAs: acting?.as || "",
    companyId,
    entRole,
    company: company
      ? {
        companyId: company.companyId,
        name: company.name,
        domain: company.domain || "",
        logoUrl: company.logoUrl || "",
        modules: resolveModules((company as CompanyDoc & { modules?: unknown }).modules),
      }
      : null,
  };
}
