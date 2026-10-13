export type SdrWorkFolder = "inbox" | "starred" | "snoozed" | "sent" | "drafts" | "important" | "spam" | "trash";

export type SdrWorkEmail = {
  id: string;
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  preview: string;
  at: string;
  labels: string[];
  starred: boolean;
  unread: boolean;
  important: boolean;
  folder: SdrWorkFolder;
  snoozedUntil?: string;
  body: string[];
  quoted?: { header: string; lines: string[] };
};

export const SDR_CAMPAIGN_LABEL_DEFAULTS: Array<{ name: string; color: string }> = [
  { name: "Fintech", color: "#3B5BDB" },
  { name: "Retail", color: "#4CAF50" },
  { name: "Ecom", color: "#F2C230" },
];

export const SDR_WORK_LABEL_DEFAULTS: Array<{ name: string; color: string }> = [
  { name: "Leadership", color: "#6366F1" },
  { name: "Partnerships", color: "#22C55E" },
  { name: "Investors", color: "#F59E0B" },
  { name: "Vendors", color: "#F43F5E" },
  { name: "Recruiting", color: "#3B82F6" },
  { name: "Internal", color: "#94A3B8" },
  { name: "External", color: "#8B5CF6" },
  { name: "Finance", color: "#2563EB" },
  { name: "Travel", color: "#D97706" },
];

export const LABEL_PALETTE = ["#3B5BDB", "#4CAF50", "#F2C230", "#8B5CF6", "#F43F5E", "#0EA5E9", "#14B8A6", "#F97316", "#64748B"];

export function labelColor(name: string, known: Array<{ name: string; color: string }> = []): string {
  const hit = known.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (hit) return hit.color;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return LABEL_PALETTE[h % LABEL_PALETTE.length];
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

export function sdrWorkEmails(me: { first: string; email: string }): SdrWorkEmail[] {
  const n = me.first || "there";
  const mine = me.email || "me@harvin.ai";
  return [
    {
      id: "w1", fromName: "Shruti Patel", fromEmail: "shruti.patel@iimranchi.ac.in", to: mine, subject: "Re: MBA Alumni Panel – Invitation",
      preview: `Hi ${n}, Would love to be a part of the panel. Let me know the date, time and format.`, at: hoursAgo(1), labels: ["External"],
      starred: true, unread: true, important: true, folder: "inbox",
      body: [`Hi ${n},`, "Would love to be a part of the panel. Let me know the date, time and format. Also, happy to connect with current students if that's helpful.", "Looking forward!", "Best,\nShruti"],
      quoted: { header: `On ${new Date(Date.now() - 20 * 3_600_000).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}, ${n} <${mine}> wrote:`, lines: ["Hi Shruti,", "We're organising an alumni panel for the incoming MBA batch and would love to have you on board. Please let me know your availability.", `Best,\n${n}`] },
    },
    {
      id: "w2", fromName: "Rohan Singh", fromEmail: "rohan.singh@northbridge.io", to: mine, subject: "Partnership Discussion",
      preview: "Are you free for a quick call this week to discuss the proposed referral partnership?", at: hoursAgo(2), labels: ["Partnerships"],
      starred: false, unread: true, important: false, folder: "inbox",
      body: [`Hi ${n},`, "Are you free for a quick call this week to discuss the proposed referral partnership? Thursday or Friday afternoon works on our side.", "Thanks,\nRohan"],
    },
    {
      id: "w3", fromName: "Google Cloud", fromEmail: "billing-noreply@google.com", to: mine, subject: "Your invoice is ready",
      preview: "Please find attached the invoice for your recent usage.", at: hoursAgo(3), labels: ["Finance"],
      starred: false, unread: false, important: false, folder: "inbox",
      body: ["Hello,", "Please find attached the invoice for your recent usage. The amount will be charged to the payment method on file.", "Google Cloud Billing"],
    },
    {
      id: "w4", fromName: "Nikita Parekh", fromEmail: "nikita@harvin.ai", to: mine, subject: "Re: GTM Strategy Deck",
      preview: "Thanks for the discussion yesterday. Sharing the deck as promised.", at: hoursAgo(26), labels: ["Internal"],
      starred: false, unread: false, important: true, folder: "inbox",
      body: [`Hi ${n},`, "Thanks for the discussion yesterday. Sharing the deck as promised — the pricing slides are still a draft.", "Nikita"],
    },
    {
      id: "w5", fromName: "Vikram Mehta", fromEmail: "vikram.mehta@corelane.com", to: mine, subject: "Product Demo Request",
      preview: "We're interested in learning more about Harvin. Can we set up a demo next week?", at: hoursAgo(29), labels: ["External"],
      starred: false, unread: false, important: false, folder: "inbox",
      body: [`Hi ${n},`, "We're interested in learning more about Harvin. Can we set up a 30-minute demo next week for our sales leadership?", "Regards,\nVikram"],
    },
    {
      id: "w6", fromName: "Air India", fromEmail: "noreply@airindia.com", to: mine, subject: "Your booking is confirmed",
      preview: "Booking reference: 6E4F2K. View your itinerary here.", at: hoursAgo(50), labels: ["Travel"],
      starred: false, unread: false, important: false, folder: "inbox",
      body: ["Dear Passenger,", "Your booking is confirmed. Booking reference: 6E4F2K.", "Please carry a valid photo ID to the airport."],
    },
    {
      id: "w7", fromName: "Ananya Rao", fromEmail: "ananya.rao@harvin.ai", to: mine, subject: "Weekly pipeline review",
      preview: "Can you add your top five accounts to the review sheet before Friday?", at: hoursAgo(74), labels: ["Leadership"],
      starred: true, unread: false, important: true, folder: "inbox",
      body: [`Hi ${n},`, "Can you add your top five accounts to the review sheet before Friday? We'll walk through next steps as a team.", "Thanks,\nAnanya"],
    },
    {
      id: "w8", fromName: "Talent Team", fromEmail: "talent@harvin.ai", to: mine, subject: "Referral bonus — open SDR roles",
      preview: "We're hiring two more SDRs in APAC. Referrals are welcome.", at: hoursAgo(98), labels: ["Recruiting"],
      starred: false, unread: false, important: false, folder: "inbox",
      body: ["Hi team,", "We're hiring two more SDRs in APAC. Referrals are welcome — the referral bonus applies after 90 days.", "Talent Team"],
    },
    {
      id: "w9", fromName: n, fromEmail: mine, to: "ananya.rao@harvin.ai", subject: "Re: Weekly pipeline review",
      preview: "Added my top accounts to the sheet — two are waiting on security reviews.", at: hoursAgo(70), labels: ["Leadership"],
      starred: false, unread: false, important: false, folder: "sent",
      body: ["Hi Ananya,", "Added my top accounts to the sheet — two are waiting on security reviews.", n],
    },
    {
      id: "w10", fromName: n, fromEmail: mine, to: "rohan.singh@northbridge.io", subject: "Re: Partnership Discussion",
      preview: "Draft: Thursday at 4 pm works for me — sending an invite.", at: hoursAgo(1.5), labels: ["Partnerships"],
      starred: false, unread: false, important: false, folder: "drafts",
      body: ["Hi Rohan,", "Thursday at 4 pm works for me — sending an invite.", n],
    },
    {
      id: "w11", fromName: "Prize Desk", fromEmail: "winner@prize-desk.biz", to: mine, subject: "You have been selected!",
      preview: "Claim your reward within 24 hours.", at: hoursAgo(40), labels: [],
      starred: false, unread: true, important: false, folder: "spam",
      body: ["Congratulations!", "Claim your reward within 24 hours by replying with your details."],
    },
  ];
}

export type SdrLinkedInProfileExtras = { about: string; location: string; connections: string; mutual: number };

const LI_LOCATIONS = ["Boise, Idaho, United States", "London, United Kingdom", "Berlin, Germany", "Bengaluru, India", "Toronto, Canada", "Sydney, Australia"];
const LI_ABOUT = [
  "People leader passionate about building high-performing, human-centric organizations. Sharing insights on the future of work, AI, and leadership.",
  "Operator focused on scaling revenue teams and the systems behind them. Always happy to swap notes on go-to-market.",
  "Procurement and supply-chain leader. Interested in tooling that removes manual coordination across vendors.",
  "Builder at heart — I lead teams that ship pragmatic technology for complex operations.",
];

export function sdrDemoLinkedInExtras(seed: string): SdrLinkedInProfileExtras {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return {
    about: LI_ABOUT[h % LI_ABOUT.length],
    location: LI_LOCATIONS[h % LI_LOCATIONS.length],
    connections: h % 3 === 0 ? "500+" : String(180 + (h % 300)),
    mutual: 1 + (h % 6),
  };
}

export const SDR_EMOJIS = ["😀", "🙂", "😊", "👍", "🙏", "🎉", "🚀", "✅", "📅", "📞", "💡", "🤝", "👋", "🔥", "⭐", "😅"];
