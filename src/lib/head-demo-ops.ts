export function seeded(key: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (const ch of String(key || "")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return (h % 10000) / 10000;
}

export function between(key: string, lo: number, hi: number, salt = 0): number {
  return Math.round(lo + seeded(key, salt) * (hi - lo));
}

export const DEMO_DIALER = {
  totals: { totalCalls: 238, answered: 96, unanswered: 142, durationMinutes: 936 },
  deltas: { totalCalls: 12, durationMinutes: 18 },
  series: [
    { date: "2026-09-08", total: 12, answered: 7, unanswered: 4 },
    { date: "2026-09-09", total: 19, answered: 11, unanswered: 4 },
    { date: "2026-09-10", total: 27, answered: 17, unanswered: 8 },
    { date: "2026-09-11", total: 33, answered: 22, unanswered: 11 },
    { date: "2026-09-12", total: 29, answered: 19, unanswered: 10 },
    { date: "2026-09-13", total: 32, answered: 19, unanswered: 10 },
    { date: "2026-09-14", total: 28, answered: 16, unanswered: 7 },
  ],
  users: [
    { user: "marcus@harvin.ai", name: "Marcus Hale", team: "Growth", totalCalls: 62, answered: 28, unanswered: 34, minutes: 312 },
    { user: "deepa@harvin.ai", name: "Deepa Krishnan", team: "Sales", totalCalls: 54, answered: 22, unanswered: 32, minutes: 268 },
    { user: "ananya@harvin.ai", name: "Ananya Rao", team: "Outbound", totalCalls: 48, answered: 18, unanswered: 30, minutes: 232 },
    { user: "priya@harvin.ai", name: "Priya Sharma", team: "Outbound", totalCalls: 42, answered: 20, unanswered: 22, minutes: 135 },
    { user: "rohan@harvin.ai", name: "Rohan Mehta", team: "Growth", totalCalls: 32, answered: 8, unanswered: 24, minutes: 109 },
  ],
};

export type DemoMailbox = {
  id: string; email: string; provider: "google" | "microsoft" | "custom"; domain: string;
  health: "Healthy" | "Issues" | "Banned" | "Unassigned"; sentToday: number; dailyLimit: number;
  sent7d: number; replyRate: number; owner: string; campaigns: number; lastSync: string;
};

export const DEMO_MAILBOXES: DemoMailbox[] = [
  { id: "m1", email: "marcus@harvin.ai", provider: "google", domain: "harvin.ai", health: "Healthy", sentToday: 40, dailyLimit: 50, sent7d: 320, replyRate: 12.5, owner: "Marcus Hale", campaigns: 4, lastSync: "2 mins ago" },
  { id: "m2", email: "deepa@harvin.ai", provider: "google", domain: "harvin.ai", health: "Healthy", sentToday: 38, dailyLimit: 50, sent7d: 285, replyRate: 10.2, owner: "Deepa Krishnan", campaigns: 3, lastSync: "5 mins ago" },
  { id: "m3", email: "ananya@harvin.ai", provider: "microsoft", domain: "harvin.ai", health: "Healthy", sentToday: 35, dailyLimit: 40, sent7d: 278, replyRate: 11.8, owner: "Ananya Rao", campaigns: 3, lastSync: "7 mins ago" },
  { id: "m4", email: "priya@harvin.ai", provider: "google", domain: "harvin.ai", health: "Issues", sentToday: 40, dailyLimit: 50, sent7d: 190, replyRate: 6.1, owner: "Priya Sharma", campaigns: 2, lastSync: "1 hour ago" },
  { id: "m5", email: "rohan@harvin.ai", provider: "microsoft", domain: "harvin.ai", health: "Healthy", sentToday: 28, dailyLimit: 40, sent7d: 162, replyRate: 9.4, owner: "Rohan Mehta", campaigns: 2, lastSync: "3 mins ago" },
  { id: "m6", email: "simran@harvin.ai", provider: "google", domain: "harvin.ai", health: "Unassigned", sentToday: 0, dailyLimit: 40, sent7d: 0, replyRate: 0, owner: "", campaigns: 0, lastSync: "" },
  { id: "m7", email: "aditya@harvin.ai", provider: "custom", domain: "outreach.co", health: "Healthy", sentToday: 32, dailyLimit: 40, sent7d: 210, replyRate: 8.9, owner: "Aditya Verma", campaigns: 1, lastSync: "12 mins ago" },
  { id: "m8", email: "neha@harvin.ai", provider: "microsoft", domain: "harvin.ai", health: "Healthy", sentToday: 30, dailyLimit: 40, sent7d: 204, replyRate: 10.1, owner: "Neha Patel", campaigns: 2, lastSync: "20 mins ago" },
  { id: "m9", email: "varun@harvin.ai", provider: "google", domain: "harvin.ai", health: "Healthy", sentToday: 22, dailyLimit: 40, sent7d: 150, replyRate: 7.8, owner: "Varun Thakkar", campaigns: 2, lastSync: "9 mins ago" },
  { id: "m10", email: "sneha@harvin.ai", provider: "google", domain: "harvin.ai", health: "Healthy", sentToday: 36, dailyLimit: 50, sent7d: 268, replyRate: 13.1, owner: "Sneha Kulkarni", campaigns: 3, lastSync: "4 mins ago" },
  { id: "m11", email: "nadia@harvin.ai", provider: "microsoft", domain: "harvin.ai", health: "Healthy", sentToday: 18, dailyLimit: 40, sent7d: 120, replyRate: 6.4, owner: "Nadia Ellis", campaigns: 1, lastSync: "15 mins ago" },
  { id: "m12", email: "hello@outreach.co", provider: "custom", domain: "outreach.co", health: "Healthy", sentToday: 25, dailyLimit: 40, sent7d: 176, replyRate: 7.2, owner: "Deepa Krishnan", campaigns: 1, lastSync: "30 mins ago" },
];

export const DEMO_SENDING = [
  { day: "Sep 8", sent: 1120, delivered: 420, bounced: 60 },
  { day: "Sep 9", sent: 1060, delivered: 380, bounced: 40 },
  { day: "Sep 10", sent: 1110, delivered: 470, bounced: 55 },
  { day: "Sep 11", sent: 980, delivered: 360, bounced: 50 },
  { day: "Sep 12", sent: 1050, delivered: 400, bounced: 45 },
  { day: "Sep 13", sent: 1000, delivered: 520, bounced: 60 },
  { day: "Sep 14", sent: 1100, delivered: 560, bounced: 70 },
];

export const DEMO_LEADERBOARD = [
  { name: "Marcus Hale", email: "sdrdemo@harvin.ai", happened: 21, opps: 8, reply: 12.4, accounts: 142, activity: 92, trend: 40 },
  { name: "Deepa Krishnan", email: "sdrheaddemo@harvin.ai", happened: 16, opps: 6, reply: 10.8, accounts: 118, activity: 84, trend: 23 },
  { name: "Ananya Rao", email: "ananya@harvin.ai", happened: 12, opps: 5, reply: 9.1, accounts: 96, activity: 78, trend: 20 },
  { name: "Priya Sharma", email: "priya@harvin.ai", happened: 10, opps: 4, reply: 8.7, accounts: 88, activity: 72, trend: 12 },
  { name: "Rohan Mehta", email: "rohan@harvin.ai", happened: 9, opps: 3, reply: 7.9, accounts: 76, activity: 68, trend: 5 },
  { name: "Neha Patel", email: "neha@harvin.ai", happened: 7, opps: 3, reply: 7.1, accounts: 64, activity: 61, trend: -3 },
  { name: "Varun Thakkar", email: "varun@harvin.ai", happened: 6, opps: 2, reply: 6.4, accounts: 58, activity: 55, trend: 4 },
  { name: "Aditya Rao", email: "aditya@harvin.ai", happened: 4, opps: 1, reply: 5.2, accounts: 41, activity: 47, trend: -6 },
];

export const DEMO_TOP_CAMPAIGNS = [
  { name: "EMEA Logistics – Q3", meetings: 48 },
  { name: "SaaS Ops Leaders", meetings: 36 },
  { name: "AI Outreach", meetings: 28 },
];

export const DEMO_TOP_INDUSTRIES = [
  { name: "Technology", meetings: 34 },
  { name: "Logistics", meetings: 28 },
  { name: "Hospitality", meetings: 18 },
];

export const DEMO_LEADER_INSIGHTS = [
  "Marcus Hale increased meetings by 40% this month.",
  "Team reply rate improved by 18% overall.",
  "Logistics and SaaS segments are driving the most meetings.",
];

export const DEMO_TEAM_MEMBERS = [
  { id: "d1", name: "Marcus Hale", email: "marcus@harvin.ai", entRole: "sdr", region: "EMEA", reportsTo: "Deepa Krishnan", status: "Active" },
  { id: "d2", name: "Deepa Krishnan", email: "deepa@harvin.ai", entRole: "ent_admin", region: "All", reportsTo: "", status: "Active" },
  { id: "d3", name: "Ananya Rao", email: "ananya@harvin.ai", entRole: "sdr", region: "North America", reportsTo: "Deepa Krishnan", status: "Active" },
  { id: "d4", name: "Priya Sharma", email: "priya@harvin.ai", entRole: "sdr", region: "India", reportsTo: "Deepa Krishnan", status: "Active" },
  { id: "d5", name: "Rohan Mehta", email: "rohan@harvin.ai", entRole: "ae", region: "India", reportsTo: "Head of Sales", status: "Active" },
  { id: "d6", name: "Nadia Ellis", email: "nadia@harvin.ai", entRole: "ae", region: "EMEA", reportsTo: "Head of Sales", status: "Active" },
  { id: "d7", name: "Simran Gupta", email: "simran@harvin.ai", entRole: "sdr", region: "APAC", reportsTo: "Deepa Krishnan", status: "Invited" },
  { id: "d8", name: "Aditya Verma", email: "aditya@harvin.ai", entRole: "revops", region: "All", reportsTo: "Deepa Krishnan", status: "Active" },
];

export const DEMO_PROFILE = {
  phone: "+91 98765 43210",
  jobTitle: "Head of SDR",
  department: "Sales",
  location: "Bangalore, India",
  linkedin: "https://www.linkedin.com/in/deepa-krishnan",
  timezone: "(GMT+05:30) India Standard Time",
  about: "Leading the SDR team at Harvin. Passionate about building high-performing sales teams and using AI to drive meaningful conversations.",
  manager: { name: "Rohan Mehta", title: "VP Sales" },
  team: "SDR Team",
  employeeId: "HAR-023",
  workAddress: ["Harvin.ai", "Koramangala, Bangalore – 560034", "India"],
  joined: "2024-08-12",
};

export const DEMO_BILLING = {
  plan: "Growth",
  blurb: "Everything you need to run and scale your SDR team.",
  price: "₹25,000 / month",
  cycle: "Monthly",
  nextBilling: "Oct 15, 2026",
  includes: ["Unlimited SDR seats", "Live intent signals", "Multi-channel campaigns", "AI coaching & insights", "CRM integrations", "Email & chat support"],
  phone: { purchased: 12, active: 10, available: 2, credits: "1,000 / month", used: "620 (62%)", extra: "₹500 / number / month" },
  mailboxes: { purchased: 15, active: 12, available: 3, credits: "50 sends / day each", used: "3,240 sends (54%)", extra: "₹300 / mailbox / month" },
  history: [
    { date: "Sep 15, 2026", desc: "Growth Plan (Monthly)", amount: "₹25,000" },
    { date: "Aug 15, 2026", desc: "Growth Plan (Monthly)", amount: "₹25,000" },
    { date: "Jul 15, 2026", desc: "Growth Plan (Monthly)", amount: "₹25,000" },
    { date: "Jun 15, 2026", desc: "Growth Plan (Monthly)", amount: "₹25,000" },
  ],
  card: { last4: "4242", expires: "05/2028" },
  address: ["123, Koramangala", "Bangalore, Karnataka – 560034, India"],
};
