export type HomeTag = "Prioritized by SDR Head" | "High Intent" | "Intent Signal" | "Engagement Spike" | "Harvin Priority" | "Assigned to you";

export type ReasonKind = "hiring" | "leader" | "pricing" | "content" | "funding" | "expansion" | "team" | "stack" | "launch" | "traffic" | "contacts" | "fit";

export type HomeAccount = {
  domain: string;
  projectId: string;
  name: string;
  industry: string;
  employees: string;
  tag: HomeTag;
  reasons: Array<{ kind: ReasonKind; text: string }>;
  fit: number;
  lastActivity: string;
  lastActivityAgo: string;
};

export type ScheduleKind = "call" | "meeting" | "internal";

export type HomeScheduleItem = {
  id: string;
  minutes: number;
  title: string;
  sub: string;
  kind: ScheduleKind;
  href: string;
};

export type ActivityKind = "reply" | "open" | "linkedin" | "download" | "ooo" | "meeting";
export type ChipTone = "green" | "orange" | "slate" | "blue" | "red";

export type HomeActivity = {
  id: string;
  kind: ActivityKind;
  name: string;
  company: string;
  action: string;
  ago: string;
  chip?: { label: string; tone: ChipTone };
  href: string;
};

export type HomeKpis = {
  newReplies: number;
  newRepliesDelta: number;
  priorityAccounts: number;
  priorityFromHead: number;
  followUpsDue: number;
  followUpsHigh: number;
  meetingsToday: number;
  meetingsTodaySub: string;
  callsRemaining: number;
  callsOnTrack: boolean;
  meetingsBooked: number;
  meetingsBookedDelta: number;
};

export type HomePayload = {
  name: string;
  live: { kpis: boolean; priority: boolean; schedule: boolean; activity: boolean };
  kpis: HomeKpis;
  priority: HomeAccount[];
  schedule: { day: string; items: HomeScheduleItem[] };
  activity: HomeActivity[];
  member?: MemberHome;
};

export type MemberSignal = { title: string; url: string; source: string; at: string; type: string; company: string; domain: string; projectId: string };
export type MemberHome = { assigned: number; newThisWeek: number; withSignals: number; strongFit: number; signals: MemberSignal[] };

export const DEMO_HOME_KPIS: HomeKpis = {
  newReplies: 7,
  newRepliesDelta: 40,
  priorityAccounts: 5,
  priorityFromHead: 2,
  followUpsDue: 12,
  followUpsHigh: 5,
  meetingsToday: 3,
  meetingsTodaySub: "1 with new account",
  callsRemaining: 18,
  callsOnTrack: true,
  meetingsBooked: 14,
  meetingsBookedDelta: 27,
};

export const DEMO_HOME_ACCOUNTS: HomeAccount[] = [
  {
    domain: "slack.com", projectId: "", name: "Slack", industry: "Collaboration Software", employees: "1,001–5,000 emp.",
    tag: "Prioritized by SDR Head",
    reasons: [{ kind: "hiring", text: "Hiring 12 sales roles" }, { kind: "leader", text: "New VP Sales (joined 1 month ago)" }],
    fit: 94, lastActivity: "CEO opened email 3x", lastActivityAgo: "2 hours ago",
  },
  {
    domain: "databricks.com", projectId: "", name: "Databricks", industry: "Data & AI", employees: "5,001–10,000 emp.",
    tag: "High Intent",
    reasons: [{ kind: "pricing", text: "Visited pricing page 3x" }, { kind: "content", text: "Downloaded whitepaper" }],
    fit: 91, lastActivity: "Engaged with LinkedIn post", lastActivityAgo: "5 hours ago",
  },
  {
    domain: "razorpay.com", projectId: "", name: "Razorpay", industry: "Fintech", employees: "1,001–5,000 emp.",
    tag: "Intent Signal",
    reasons: [{ kind: "funding", text: "Recently raised Series D ($150M)" }, { kind: "expansion", text: "Expanding in SEA" }],
    fit: 87, lastActivity: "Opened email", lastActivityAgo: "1 day ago",
  },
  {
    domain: "notion.so", projectId: "", name: "Notion", industry: "Productivity SaaS", employees: "501–1,000 emp.",
    tag: "Engagement Spike",
    reasons: [{ kind: "team", text: "Hiring SDR team" }, { kind: "stack", text: "Tech stack change (Salesforce)" }],
    fit: 82, lastActivity: "Replied to email", lastActivityAgo: "2 days ago",
  },
  {
    domain: "airbnb.com", projectId: "", name: "Airbnb", industry: "Travel & Hospitality", employees: "5,001–10,000 emp.",
    tag: "Harvin Priority",
    reasons: [{ kind: "launch", text: "New product launch" }, { kind: "traffic", text: "Increased website traffic" }],
    fit: 78, lastActivity: "", lastActivityAgo: "",
  },
  {
    domain: "figma.com", projectId: "", name: "Figma", industry: "Design Software", employees: "1,001–5,000 emp.",
    tag: "Engagement Spike",
    reasons: [{ kind: "team", text: "Hiring RevOps lead" }, { kind: "content", text: "Read 3 case studies" }],
    fit: 76, lastActivity: "Clicked email link", lastActivityAgo: "3 days ago",
  },
  {
    domain: "freshworks.com", projectId: "", name: "Freshworks", industry: "CRM & Support SaaS", employees: "5,001–10,000 emp.",
    tag: "Harvin Priority",
    reasons: [{ kind: "expansion", text: "Opening US sales office" }, { kind: "traffic", text: "Increased website traffic" }],
    fit: 74, lastActivity: "", lastActivityAgo: "",
  },
];

type DemoSlot = Omit<HomeScheduleItem, "id" | "href">;

const DEMO_DAYS: DemoSlot[][] = [
  [
    { minutes: 570, title: "Follow-up Call", sub: "Acme Corp – Sarah Williams", kind: "call" },
    { minutes: 660, title: "Discovery Meeting", sub: "Globex – John Smith", kind: "meeting" },
    { minutes: 810, title: "Internal Team Sync", sub: "Sales Team", kind: "internal" },
    { minutes: 900, title: "Discovery Call", sub: "Thyleads – Priya Patel", kind: "meeting" },
    { minutes: 990, title: "Follow-up Call", sub: "Stark Industries – Mark Lee", kind: "call" },
  ],
  [
    { minutes: 600, title: "Demo Walkthrough", sub: "Databricks – Alex Chen", kind: "meeting" },
    { minutes: 720, title: "Pipeline Review", sub: "SDR Head 1:1", kind: "internal" },
    { minutes: 870, title: "Follow-up Call", sub: "Razorpay – Priya Patel", kind: "call" },
    { minutes: 960, title: "Intro Call", sub: "Notion – Mark Lee", kind: "call" },
  ],
  [
    { minutes: 540, title: "Weekly Stand-up", sub: "Sales Team", kind: "internal" },
    { minutes: 690, title: "Discovery Meeting", sub: "Airbnb – Alex Kim", kind: "meeting" },
    { minutes: 840, title: "Follow-up Call", sub: "Slack – Sarah Williams", kind: "call" },
  ],
];

export function demoScheduleFor(day: string, today: string): HomeScheduleItem[] {
  const a = new Date(`${day}T00:00:00`).getTime();
  const b = new Date(`${today}T00:00:00`).getTime();
  const offset = Math.round((a - b) / 86_400_000);
  const dow = new Date(`${day}T00:00:00`).getDay();
  if (dow === 0 || dow === 6) return [];
  const slots = DEMO_DAYS[((offset % DEMO_DAYS.length) + DEMO_DAYS.length) % DEMO_DAYS.length];
  return slots.map((s, i) => ({ ...s, id: `demo-${day}-${i}`, href: s.kind === "call" ? "/dialer" : "/meetings" }));
}

export const DEMO_HOME_ACTIVITY: HomeActivity[] = [
  { id: "a1", kind: "reply", name: "Sarah Williams", company: "Slack", action: "Replied to your email", ago: "2h ago", chip: { label: "Positive", tone: "green" }, href: "/inbox" },
  { id: "a2", kind: "open", name: "John Smith", company: "Databricks", action: "Opened your email 4 times", ago: "3h ago", chip: { label: "High Intent", tone: "orange" }, href: "/inbox" },
  { id: "a3", kind: "linkedin", name: "Priya Patel", company: "Razorpay", action: "Engaged with your LinkedIn post", ago: "5h ago", href: "/inbox?ch=linkedin" },
  { id: "a4", kind: "download", name: "Mark Lee", company: "Notion", action: "Downloaded case study", ago: "1d ago", href: "/accounts" },
  { id: "a5", kind: "ooo", name: "Alex Kim", company: "Airbnb", action: "Replied to your email", ago: "1d ago", chip: { label: "Out of Office", tone: "slate" }, href: "/inbox" },
];
