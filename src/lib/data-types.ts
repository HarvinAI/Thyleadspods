export interface ClientProject {
  id: string;
  clientId: string;
  clientName: string;
  assignedPod: string;
  monthlyTargetExternal: number;
  weeklyTargetExternal: number;
  monthlyTargetInternal: number;
  targetsAchieved: number;
  meetingCompleted: number;
  meetingBooked: number;
  websiteUrl?: string;
  logoUrl?: string;
  assignedMembers?: string[];
  smartleadCampaignIds?: string[];
  clientPortalTabs?: string[];
  notificationEmails?: string[];
  archived?: boolean;
  archivedAt?: string;
}

export const ALL_PORTAL_TABS = [
  "meetings",
  "campaigns",
  "linkedin-campaigns",
  "inbox",
  "accounts",
  "leads",
  "watchlist",
  "lookalike",
  "intelligence",
  "templates",
  "reports",
  "mailboxes",
  "onboarding",
  "team",
  "orgmembers",
  "settings",
] as const;

export type PortalTab = (typeof ALL_PORTAL_TABS)[number];

// The superadmin toggles which tabs a client sees — including the org "Dashboard"
// (team). "orgmembers" is auto-shown alongside it to the Org Admin, not a toggle.
// "settings" is always shown to the client (managed in client-portal), not a superadmin toggle.
export const CONFIGURABLE_PORTAL_TABS: PortalTab[] = ALL_PORTAL_TABS.filter((t) => t !== "orgmembers" && t !== "settings");

export const PORTAL_TAB_DEFAULTS: PortalTab[] = ["meetings", "onboarding"];

export const PORTAL_TAB_LABELS: Record<PortalTab, string> = {
  meetings: "Meeting Details",
  campaigns: "Campaign Details",
  "linkedin-campaigns": "LinkedIn Campaign",
  inbox: "Inbox",
  accounts: "Verified Database",
  leads: "Data Building",
  watchlist: "Watchlist",
  lookalike: "Look-a-like",
  intelligence: "Account Intelligence",
  templates: "Templates",
  reports: "Reports",
  mailboxes: "Mailboxes",
  onboarding: "Onboarding",
  team: "Dashboard",
  orgmembers: "Members",
  settings: "Settings",
};

export function effectivePortalTabs(project: { clientPortalTabs?: string[] } | null | undefined): PortalTab[] {
  const stored = project?.clientPortalTabs;
  if (!Array.isArray(stored)) return PORTAL_TAB_DEFAULTS;
  const valid = stored.filter((t): t is PortalTab => (ALL_PORTAL_TABS as readonly string[]).includes(t));
  return valid.length > 0 ? valid : PORTAL_TAB_DEFAULTS;
}
