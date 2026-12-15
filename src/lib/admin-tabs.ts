export type AdminTab = {
  key: string;
  label: string;
  href: string;
  roles: Array<"superadmin" | "admin" | "pod">;
};

export const ADMIN_TABS: AdminTab[] = [
  { key: "dashboard", label: "Dashboard", href: "/", roles: ["superadmin", "admin", "pod"] },
  { key: "inbox", label: "Master Inbox", href: "/inbox", roles: ["superadmin", "admin", "pod"] },
  { key: "campaigns", label: "Master Campaigns", href: "/campaigns", roles: ["superadmin", "admin"] },
  { key: "templates", label: "Template Library", href: "/templates", roles: ["superadmin", "admin"] },
  { key: "accounts", label: "Master Accounts", href: "/master-accounts", roles: ["superadmin", "admin", "pod"] },
  { key: "mailboxes", label: "Master Infra", href: "/mailboxes", roles: ["superadmin", "admin"] },
  { key: "reports", label: "Master Report", href: "/reports", roles: ["superadmin", "admin"] },
  { key: "master-meetings", label: "Master Meetings", href: "/master-meetings", roles: ["superadmin", "admin"] },
  { key: "onboarding", label: "Onboarding", href: "/onboarding/intake", roles: ["superadmin", "admin"] },
  { key: "dialer", label: "Dialer", href: "/dialer", roles: ["superadmin", "admin", "pod"] },
  { key: "twilio", label: "Calling", href: "/twilio", roles: ["superadmin", "admin"] },
  { key: "attendance", label: "Attendance", href: "/attendance", roles: ["superadmin", "admin", "pod"] },
  { key: "leaderboard", label: "Leaderboard", href: "/leaderboard", roles: ["superadmin", "admin", "pod"] },
  { key: "signatures", label: "Signatures", href: "/signatures", roles: ["superadmin", "pod"] },
  { key: "harvin-signature", label: "Harvin Signature", href: "/harvin-signature", roles: ["superadmin", "admin", "pod"] },
  { key: "members", label: "Members", href: "/members", roles: ["superadmin"] },
  { key: "hr-letters", label: "HR Letters", href: "/hr-letters", roles: ["superadmin"] },
  { key: "subscriptions", label: "Subscription Dashboard", href: "/subscriptions", roles: ["superadmin"] },
  { key: "payroll", label: "Payroll", href: "/subscriptions/payroll", roles: ["superadmin"] },
];

export const ADMIN_TAB_KEYS = ADMIN_TABS.map((t) => t.key);

export function tabsForRole(role: string): AdminTab[] {
  return ADMIN_TABS.filter((t) => (t.roles as string[]).includes(role));
}

export type ClientAccessLevel = "write" | "read" | "none";

export function isTabVisible(role: string, key: string, accessTabs?: string[] | null): boolean {
  const tab = ADMIN_TABS.find((t) => t.key === key);
  if (!tab) return false;
  if (!(tab.roles as string[]).includes(role)) return false;
  if (Array.isArray(accessTabs)) return accessTabs.includes(key);
  return true;
}

const TAB_HREFS: Record<string, string> = Object.fromEntries(ADMIN_TABS.map((t) => [t.key, t.href]));
TAB_HREFS.organizations = "/organizations";
TAB_HREFS.access = "/access";

export function hasTabAccess(role: string, accessTabs: string[] | null | undefined, key: string): boolean {
  if (Array.isArray(accessTabs)) return accessTabs.includes(key);
  const tab = ADMIN_TABS.find((t) => t.key === key);
  return !!tab && (tab.roles as string[]).includes(role);
}

export function firstAccessibleHref(role: string, accessTabs: string[] | null | undefined): string {
  const order = [...ADMIN_TABS.map((t) => t.key), "organizations", "access"];
  if (Array.isArray(accessTabs)) {
    const first = order.find((k) => accessTabs.includes(k)) || accessTabs[0];
    return (first && TAB_HREFS[first]) || "/attendance";
  }
  const roleTabs = tabsForRole(role);
  return roleTabs[0]?.href || "/";
}

export function clientAccessLevel(clientAccess: Record<string, string> | null | undefined, projectId: string): ClientAccessLevel {
  const v = clientAccess?.[projectId];
  if (v === "read" || v === "none" || v === "write") return v;
  return "write";
}

export function canWriteClient(clientAccess: Record<string, string> | null | undefined, projectId: string): boolean {
  return clientAccessLevel(clientAccess, projectId) === "write";
}

export function canWriteFor(role: string, clientAccess: Record<string, string> | null | undefined, projectId: string): boolean {
  const lvl = clientAccess?.[projectId];
  if (role === "client") return lvl === "write";
  return lvl !== "read" && lvl !== "none";
}

export function canReadClient(clientAccess: Record<string, string> | null | undefined, projectId: string): boolean {
  return clientAccessLevel(clientAccess, projectId) !== "none";
}
