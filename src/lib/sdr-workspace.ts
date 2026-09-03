import type { ClientProject } from "@/lib/data-types";

/**
 * An SDR's own workspace, as the browser needs to know about it.
 *
 * `sdrProjectId` in enterprise.ts is the same rule, but that module reaches for Mongoose
 * the moment it is imported — fine on a route, fatal in a sidebar. So the derivation
 * lives here too, deliberately duplicated rather than dragged across the boundary, and
 * confirmed against the project list before it is used.
 */
export function sdrWorkspaceId(
  projects: ClientProject[],
  user: { email?: string; companyId?: string; name?: string } | null | undefined,
): string {
  const email = String(user?.email || "").trim().toLowerCase();
  if (!email) return "";
  const local = email.split("@")[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const deterministic = `${user?.companyId || ""}__${local}`;
  if (projects.some((p) => p.id === deterministic)) return deterministic;
  // An SDR added before the id rule settled still has a project; it is named after them.
  const byName = projects.find(
    (p) => (p.clientName || "").trim().toLowerCase() === String(user?.name || "").trim().toLowerCase(),
  );
  return byName?.id || "";
}

/**
 * What an SDR runs their book from.
 *
 * These are the client workspace's own sections — the SDR IS the project, so every one of
 * them is already scoped to that person's accounts, campaigns, replies and numbers. They
 * are listed here so the main sidebar can offer them directly instead of a second rail
 * appearing inside the page.
 *
 * Onboarding is absent on purpose: it is the agency's intake form for a new client, and an
 * SDR is not a client being onboarded.
 */
export const SDR_SECTIONS: Array<{ tab: string; label: string; icon: string }> = [
  { tab: "meetings", label: "Meeting Details", icon: "CalendarClock" },
  { tab: "inbox", label: "Inbox", icon: "Inbox" },
  { tab: "campaigns", label: "Email Campaign", icon: "Megaphone" },
  { tab: "linkedin", label: "LinkedIn", icon: "Users" },
  { tab: "lead-building", label: "Data Building", icon: "Building2" },
  { tab: "verified-accounts", label: "Verified Database", icon: "BadgeCheck" },
  { tab: "watchlist", label: "Watchlist", icon: "Star" },
  { tab: "look-a-like", label: "Look-a-like", icon: "Target" },
  { tab: "intelligence", label: "Account Intelligence", icon: "Sparkles" },
  { tab: "tech-scanner", label: "Tech Scanner", icon: "Search" },
  { tab: "templates", label: "Templates", icon: "FileText" },
  { tab: "reports", label: "Reports", icon: "BarChart3" },
  { tab: "mailboxes", label: "Mailboxes", icon: "Mail" },
  { tab: "dialer", label: "Dialer", icon: "Phone" },
];
