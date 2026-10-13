export const DEMO_INBOX_LABELS = [
  { name: "EMEA", color: "#3B5BDB" },
  { name: "India", color: "#4CAF50" },
  { name: "Australia", color: "#F2C230" },
];

export type WorkFolder = "inbox" | "starred" | "snoozed" | "sent" | "drafts" | "important" | "spam" | "trash";

export const WORK_FOLDERS: Array<{ key: WorkFolder; label: string; count?: number }> = [
  { key: "inbox", label: "Inbox", count: 24 },
  { key: "starred", label: "Starred" },
  { key: "snoozed", label: "Snoozed" },
  { key: "sent", label: "Sent" },
  { key: "drafts", label: "Drafts", count: 6 },
  { key: "important", label: "Important" },
  { key: "spam", label: "Spam", count: 3 },
  { key: "trash", label: "Trash" },
];

export const WORK_LABELS = [
  { name: "Leadership", color: "#6366F1", count: 12 },
  { name: "Partnerships", color: "#22C55E", count: 8 },
  { name: "Investors", color: "#F59E0B", count: 5 },
  { name: "Vendors", color: "#F43F5E", count: 4 },
  { name: "Recruiting", color: "#3B82F6", count: 3 },
  { name: "Internal", color: "#94A3B8", count: 2 },
];

export type WorkTag = "External" | "Partnerships" | "Finance" | "Internal" | "Travel" | "Leadership" | "Investors";

export const WORK_TAG_STYLE: Record<WorkTag, string> = {
  External: "bg-violet-50 text-violet-600 border-violet-200",
  Partnerships: "bg-emerald-50 text-emerald-600 border-emerald-200",
  Finance: "bg-blue-50 text-blue-600 border-blue-200",
  Internal: "bg-slate-100 text-slate-600 border-slate-200",
  Travel: "bg-amber-50 text-amber-700 border-amber-200",
  Leadership: "bg-indigo-50 text-indigo-600 border-indigo-200",
  Investors: "bg-orange-50 text-orange-600 border-orange-200",
};

export type WorkEmail = {
  id: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  preview: string;
  time: string;
  date: string;
  tag: WorkTag;
  starred: boolean;
  unread: boolean;
  folder: WorkFolder;
  body: string[];
  quoted?: { header: string; lines: string[] };
};

export const WORK_EMAILS: WorkEmail[] = [
  {
    id: "w1", fromName: "Shruti Patel", fromEmail: "shruti.patel@iimranchi.ac.in", subject: "Re: MBA Alumni Panel – Invitation",
    preview: "Hi Deepa, Would love to be a part of the panel. Let me kn...", time: "10:24 AM", date: "Sep 9, 2026, 10:24 AM", tag: "External", starred: true, unread: true, folder: "inbox",
    body: ["Hi Deepa,", "Would love to be a part of the panel. Let me know the date, time and format. Also, happy to connect with current students if that's helpful.", "Looking forward!", "Best,\nShruti"],
    quoted: { header: "On Sep 8, 2026 at 6:12 PM, Deepa Krishnan <deepa@harvin.ai> wrote:", lines: ["Hi Shruti,", "We're organising an alumni panel for the incoming MBA batch and would love to have you on board. Please let me know your availability.", "Best,\nDeepa"] },
  },
  {
    id: "w2", fromName: "Rohan Singh", fromEmail: "rohan.singh@northbridge.io", subject: "Partnership Discussion",
    preview: "Are you free for a quick call this week to discuss the pro...", time: "9:17 AM", date: "Sep 9, 2026, 9:17 AM", tag: "Partnerships", starred: false, unread: true, folder: "inbox",
    body: ["Hi Deepa,", "Are you free for a quick call this week to discuss the proposed referral partnership? Thursday or Friday afternoon works on our side.", "Thanks,\nRohan"],
  },
  {
    id: "w3", fromName: "Google Cloud", fromEmail: "billing-noreply@google.com", subject: "Your invoice is ready",
    preview: "Please find attached the invoice for your recent usage.", time: "8:03 AM", date: "Sep 9, 2026, 8:03 AM", tag: "Finance", starred: false, unread: false, folder: "inbox",
    body: ["Hello,", "Please find attached the invoice for your recent usage. The amount will be charged to the payment method on file.", "— Google Cloud Billing"],
  },
  {
    id: "w4", fromName: "Nikita Parekh", fromEmail: "nikita@harvin.ai", subject: "Re: GTM Strategy Deck",
    preview: "Thanks for the discussion yesterday. Sharing the deck a...", time: "Sep 8", date: "Sep 8, 2026, 5:40 PM", tag: "Internal", starred: false, unread: false, folder: "inbox",
    body: ["Hi Deepa,", "Thanks for the discussion yesterday. Sharing the deck as promised — the pricing slides are still a draft.", "Nikita"],
  },
  {
    id: "w5", fromName: "Vikram Mehta", fromEmail: "vikram.mehta@corelane.com", subject: "Product Demo Request",
    preview: "We're interested in learning more about Harvin. Can we ...", time: "Sep 8", date: "Sep 8, 2026, 11:02 AM", tag: "External", starred: false, unread: false, folder: "inbox",
    body: ["Hi,", "We're interested in learning more about Harvin. Can we set up a 30-minute demo next week for our sales leadership?", "Regards,\nVikram"],
  },
  {
    id: "w6", fromName: "Air India", fromEmail: "noreply@airindia.com", subject: "Your booking is confirmed",
    preview: "Booking reference: 6E4F2K. View your itinerary here.", time: "Sep 7", date: "Sep 7, 2026, 7:45 PM", tag: "Travel", starred: false, unread: false, folder: "inbox",
    body: ["Dear Deepa Krishnan,", "Your booking is confirmed. Booking reference: 6E4F2K.", "View your itinerary in the Air India app."],
  },
  {
    id: "w7", fromName: "Deepa Krishnan", fromEmail: "deepa@harvin.ai", subject: "Q4 hiring plan",
    preview: "Sharing the draft plan for two more SDRs in APAC...", time: "Sep 6", date: "Sep 6, 2026, 4:10 PM", tag: "Leadership", starred: false, unread: false, folder: "sent",
    body: ["Team,", "Sharing the draft plan for two more SDRs in APAC. Comments by Friday please.", "Deepa"],
  },
  {
    id: "w8", fromName: "Deepa Krishnan", fromEmail: "deepa@harvin.ai", subject: "Board update – September",
    preview: "Draft: pipeline is up 18% week on week...", time: "Sep 5", date: "Sep 5, 2026, 9:00 AM", tag: "Investors", starred: false, unread: false, folder: "drafts",
    body: ["Draft: pipeline is up 18% week on week, driven by higher connect rates."],
  },
];

export const WORK_TOTAL = 1248;
