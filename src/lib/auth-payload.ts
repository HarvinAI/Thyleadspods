import { companyById, tabsForEnterpriseRole, asEnterpriseRole, type CompanyDoc } from "@/lib/enterprise";
import { activeImpersonation } from "@/lib/tenancy";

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
  /** True when this is a platform admin switched into a customer's workspace. */
  impersonating: boolean;
  companyId: string;
  entRole: "" | "ent_admin" | "sdr" | "ae";
  company: { companyId: string; name: string; domain: string; logoUrl: string } | null;
};

export type UserDoc = {
  name?: string; email?: string; role?: string; podId?: string; projectId?: string;
  avatarUrl?: string; approverId?: string; status?: string;
  accessTabs?: unknown; clientAccess?: unknown;
  orgId?: string; orgRole?: string; canViewAllAttendance?: boolean;
  accountType?: string; companyId?: string; entRole?: string; accessTabsOverride?: unknown;
};

/**
 * Build the client-facing user. Resolves the company for enterprise members so the shell
 * can brand itself immediately rather than flashing the agency identity first.
 */
export async function publicUserPayload(doc: UserDoc): Promise<PublicUser> {
  let accountType: "agency" | "enterprise" = doc.accountType === "enterprise" ? "enterprise" : "agency";
  let companyId = doc.companyId || "";
  let entRole: PublicUser["entRole"] = (doc.entRole as PublicUser["entRole"]) || "";

  // A platform admin working inside a customer's workspace is presented AS that
  // workspace. Without this the server answers as the company while the interface still
  // renders agency chrome — "Client Name", "Add Client" — over the company's own data.
  const acting = accountType === "enterprise" ? null : await activeImpersonation(doc.email || "").catch(() => null);
  const impersonating = !!acting;
  if (acting) {
    accountType = "enterprise";
    companyId = acting.companyId;
    entRole = "ent_admin";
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
    // An enterprise account's surface comes from its ROLE, not from whatever was stored
    // when it signed up: accessTabs is rewritten on every role change, so reading it back
    // left accounts on an old set and let the definition and the data drift apart.
    //
    // The one thing that outranks the role is a grant somebody deliberately made in Access
    // Control, which is kept in its own field precisely so a later promotion cannot
    // silently erase it.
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
    companyId,
    entRole,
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
