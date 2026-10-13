import type { ClientProject } from "@/lib/data-types";

export function sdrWorkspaceId(
  projects: ClientProject[],
  user: { email?: string; companyId?: string; name?: string } | null | undefined,
): string {
  const email = String(user?.email || "").trim().toLowerCase();
  if (!email) return "";
  const local = email.split("@")[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const deterministic = `${user?.companyId || ""}__${local}`;
  if (projects.some((p) => p.id === deterministic)) return deterministic;
  const byName = projects.find(
    (p) => (p.clientName || "").trim().toLowerCase() === String(user?.name || "").trim().toLowerCase(),
  );
  return byName?.id || "";
}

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
