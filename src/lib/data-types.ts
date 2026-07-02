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
] as const;

export type PortalTab = (typeof ALL_PORTAL_TABS)[number];

export const PORTAL_TAB_DEFAULTS: PortalTab[] = ["meetings", "onboarding"];

export const PORTAL_TAB_LABELS: Record<PortalTab, string> = {
  meetings: "Meeting Details",
  campaigns: "Campaign Details",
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
  team: "Team",
};

export function effectivePortalTabs(project: { clientPortalTabs?: string[] } | null | undefined): PortalTab[] {
  const stored = project?.clientPortalTabs;
  if (!Array.isArray(stored)) return PORTAL_TAB_DEFAULTS;
  const valid = stored.filter((t): t is PortalTab => (ALL_PORTAL_TABS as readonly string[]).includes(t));
  return valid.length > 0 ? valid : PORTAL_TAB_DEFAULTS;
}
