export type SdrThread = {
  threadKey: string;
  leadId: number;
  campaignId: number;
  campaignName: string;
  leadFirstName: string;
  leadLastName: string;
  leadEmail: string;
  leadCompany: string;
  leadTitle: string;
  leadPhone: string;
  category: string;
  replyCount: number;
  lastReplyAt: string | null;
  lastReplyPreview: string;
  lastReplySubject: string;
  unread: boolean;
  starred: boolean;
  archived: boolean;
  assignedTo: string;
  labels: string[];
  snoozedUntil: string | null;
  reminderAt: string | null;
  note: string;
};

export type SdrMessage = {
  messageId: string;
  time: string | null;
  type: string;
  subject: string;
  body: string;
  fromEmail: string;
  toEmail: string;
  manualReply?: boolean;
  sentBy?: string;
};

export type FolderKey = "inbox" | "unread" | "drafts" | "sent" | "important" | "snoozed" | "reminders" | "scheduled" | "archived" | "untracked";

export type ListResponse = {
  me: { name: string; email: string };
  threads: SdrThread[];
  total: number;
  offset: number;
  limit: number;
  folderCounts: Record<FolderKey, number>;
  facets: {
    categories: Array<{ key: string; count: number }>;
    campaigns: Array<{ id: number; name: string; count: number }>;
    labels: Array<{ name: string; count: number }>;
  };
  availableCategories: Array<{ id: number; name: string }>;
  members: Array<{ name: string; email: string; role: string }>;
  templates: Array<{ id: string; name: string; subject: string; body: string }>;
  lastSyncedAt: string | null;
};

export function leadName(t: Pick<SdrThread, "leadFirstName" | "leadLastName" | "leadEmail">): string {
  const full = `${t.leadFirstName || ""} ${t.leadLastName || ""}`.trim();
  if (full) return full;
  const local = (t.leadEmail || "").split("@")[0] || "";
  const parts = local.split(/[._\-+]+/).filter((p) => p && /^[a-zA-Z]/.test(p));
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ") || t.leadEmail || "Unknown";
}
