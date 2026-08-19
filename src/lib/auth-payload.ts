import { companyById, type CompanyDoc } from "@/lib/enterprise";

// One definition of "the signed-in user" for every endpoint that returns one.
//
// /me and verify-otp had drifted into returning different shapes, so a field added for
// one login path was simply absent on the other — which for tenancy would mean an
// enterprise user landing on the agency dashboard depending on how they signed in.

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

  /** "agency" (the served-by-us flow) or "enterprise" (a company running its own outbound). */
  accountType: "agency" | "enterprise";
  companyId: string;
  entRole: "" | "ent_admin" | "sdr";
  company: { companyId: string; name: string; domain: string; logoUrl: string } | null;
};

export type UserDoc = {
  name?: string; email?: string; role?: string; podId?: string; projectId?: string;
  avatarUrl?: string; approverId?: string; status?: string;
  accessTabs?: unknown; clientAccess?: unknown;
  orgId?: string; orgRole?: string; canViewAllAttendance?: boolean;
  accountType?: string; companyId?: string; entRole?: string;
};

/**
 * Build the client-facing user. Resolves the company for enterprise members so the shell
 * can brand itself immediately rather than flashing the agency identity first.
 */
export async function publicUserPayload(doc: UserDoc): Promise<PublicUser> {
  const accountType = doc.accountType === "enterprise" ? "enterprise" : "agency";
  let company: CompanyDoc | null = null;
  if (accountType === "enterprise" && doc.companyId) {
    company = await companyById(doc.companyId).catch(() => null);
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
    accessTabs: Array.isArray(doc.accessTabs) ? (doc.accessTabs as string[]) : null,
    clientAccess: doc.clientAccess && typeof doc.clientAccess === "object" ? (doc.clientAccess as Record<string, string>) : {},
    orgId: doc.orgId || "",
    orgRole: doc.orgRole || "",
    canViewAllAttendance: !!doc.canViewAllAttendance,
    accountType,
    companyId: doc.companyId || "",
    entRole: (doc.entRole as PublicUser["entRole"]) || "",
    company: company
      ? {
        companyId: company.companyId,
        name: company.name,
        domain: company.domain || "",
        logoUrl: company.logoUrl || "",
      }
      : null,
  };
}
