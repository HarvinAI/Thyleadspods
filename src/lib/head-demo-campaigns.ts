export type HeadCampaignChannel = "email" | "linkedin";
export type HeadCampaignStatus = "active" | "paused" | "completed" | "draft";

export type HeadCampaignCard = {
  id: string;
  number: string;
  name: string;
  status: HeadCampaignStatus;
  channel: HeadCampaignChannel;
  audience: string;
  summary: string;
  owner: string;
  completionPct: number;
  done: number;
  planned: number;
  unit: "emails" | "invites";
  opens: number;
  replies: number;
  positive: number;
  bounces: number;
  unsubscribed: number;
  leads: number;
  meetings: number;
  startedAt: string;
  endsAt: string;
  lastActivityAt: string;
  projectId: string;
  demo: boolean;
};

export type DailyPoint = { date: string; sent: number; opened: number; clicked: number; replied: number; bounced: number };
export type StepPoint = { step: number; label: string; sent: number; opened: number; replied: number; bounced: number };

export type HeadCampaignDetail = {
  card: HeadCampaignCard;
  totals: { contacted: number; uniqueReplied: number; uniqueRepliedOoo: number; positive: number; meetings: number; sent: number; opened: number; clicked: number; replied: number; bounced: number; signups: number };
  daily: DailyPoint[];
  prediction: Array<{ date: string; sent: number }>;
  steps: StepPoint[];
  senderHealth: { score: number; total: number; banned: number; healthy: boolean; active: number };
  leadStats: { total: number; contacted: number; inProgress: number; bounced: number; unsubscribed: number };
  leadQuality: Array<{ label: string; value: number; color: string }>;
  leads: Array<{ name: string; email: string; company: string; title: string; status: string; step: number; opened: boolean; replied: boolean }>;
  angles: Array<{ signal: string; angle: string; accounts: number; replyRate: number }>;
  sequences: Array<{ step: number; delayDays: number; subject: string; body: string }>;
  settings: { timezone: string; days: string; window: string; dailyLimit: number; mailboxes: string[]; trackOpens: boolean; stopOnReply: boolean };
};

export const DEMO_HEAD_CAMPAIGNS: HeadCampaignCard[] = [
  { id: "900002", number: "900002", name: "SaaS Ops Leaders — Founder-led", status: "active", channel: "linkedin", audience: "Targeting Series A–B SaaS founders in US", summary: "Three-step sequence with a case-study follow-up.", owner: "Priya Kapoor", completionPct: 73, done: 4380, planned: 6000, unit: "emails", opens: 2410, replies: 371, positive: 94, bounces: 53, unsubscribed: 18, leads: 1200, meetings: 11, startedAt: "2026-09-08", endsAt: "2026-10-08", lastActivityAt: "2026-09-14T10:00:00Z", projectId: "", demo: true },
  { id: "900001", number: "900001", name: "EMEA Logistics — Q3 Outbound", status: "active", channel: "email", audience: "Logistics & supply chain companies in EMEA", summary: "Multi-channel outreach to procurement heads.", owner: "Marcus Hale", completionPct: 100, done: 2000, planned: 2000, unit: "emails", opens: 1560, replies: 148, positive: 18, bounces: 24, unsubscribed: 6, leads: 2000, meetings: 12, startedAt: "2026-09-01", endsAt: "2026-09-30", lastActivityAt: "2026-09-14T09:30:00Z", projectId: "", demo: true },
  { id: "900004", number: "900004", name: "FinTech Growth — RevOps", status: "active", channel: "linkedin", audience: "FinTech companies, RevOps & Growth leaders", summary: "Value-led outreach with product teardown.", owner: "Ananya Sharma", completionPct: 68, done: 610, planned: 900, unit: "emails", opens: 312, replies: 46, positive: 12, bounces: 8, unsubscribed: 2, leads: 300, meetings: 6, startedAt: "2026-09-01", endsAt: "2026-09-30", lastActivityAt: "2026-09-13T15:00:00Z", projectId: "", demo: true },
  { id: "900005", number: "900005", name: "AI Startups — Founder Outreach", status: "active", channel: "email", audience: "Early-stage AI startups in US & India", summary: "Personalized outreach with founder insights.", owner: "Sneha Kulkarni", completionPct: 60, done: 358, planned: 600, unit: "emails", opens: 201, replies: 54, positive: 11, bounces: 6, unsubscribed: 1, leads: 200, meetings: 5, startedAt: "2026-08-28", endsAt: "2026-09-28", lastActivityAt: "2026-09-12T11:00:00Z", projectId: "", demo: true },
  { id: "900006", number: "900006", name: "LinkedIn — Procurement Heads", status: "paused", channel: "linkedin", audience: "Connecting with procurement leaders in manufacturing", summary: "Thought leadership + connection follow up.", owner: "Rohan Jain", completionPct: 53, done: 420, planned: 800, unit: "invites", opens: 210, replies: 37, positive: 6, bounces: 12, unsubscribed: 0, leads: 800, meetings: 3, startedAt: "2026-08-15", endsAt: "2026-09-15", lastActivityAt: "2026-09-05T10:00:00Z", projectId: "", demo: true },
  { id: "900007", number: "900007", name: "Enterprise SaaS — VP Sales", status: "active", channel: "email", audience: "Mid-market & enterprise SaaS in North America", summary: "Executive outreach with customer references.", owner: "Neha Patel", completionPct: 73, done: 1100, planned: 1500, unit: "emails", opens: 620, replies: 92, positive: 21, bounces: 18, unsubscribed: 4, leads: 500, meetings: 5, startedAt: "2026-08-10", endsAt: "2026-09-30", lastActivityAt: "2026-09-11T14:00:00Z", projectId: "", demo: true },
  { id: "900003", number: "900003", name: "Security Infra — CISO Outreach", status: "completed", channel: "email", audience: "Security leaders at mid-market SaaS", summary: "Four-step sequence anchored on a breach-cost benchmark.", owner: "Varun Thakkar", completionPct: 100, done: 2400, planned: 2400, unit: "emails", opens: 1280, replies: 166, positive: 31, bounces: 29, unsubscribed: 9, leads: 600, meetings: 9, startedAt: "2026-07-01", endsAt: "2026-07-31", lastActivityAt: "2026-07-31T12:00:00Z", projectId: "", demo: true },
  { id: "900008", number: "900008", name: "Platform Expansion — Existing Logos", status: "completed", channel: "email", audience: "Current customers with room to expand", summary: "Expansion plays tied to product usage.", owner: "Aditya Rao", completionPct: 100, done: 900, planned: 900, unit: "emails", opens: 540, replies: 81, positive: 17, bounces: 7, unsubscribed: 2, leads: 300, meetings: 4, startedAt: "2026-06-10", endsAt: "2026-07-10", lastActivityAt: "2026-07-10T12:00:00Z", projectId: "", demo: true },
];

export const DEMO_CAMPAIGN_KPIS = { active: 6, activeDelta: 20, leadsInMotion: 3240, meetings: 42, meetingsDelta: 35, openRate: 53.2, openRateDelta: 6 };

function dayKey(base: string, add: number): string {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + add);
  return d.toISOString().slice(0, 10);
}

const DAILY_SENT = [180, 150, 240, 140, 230, 280, 360, 230, 210, 520, 180, 250, 230, 210, 260, 250, 290, 230, 170, 160, 180, 200, 160, 120, 80, 130, 90, 20, 0, 0];

function demoDaily(): DailyPoint[] {
  return DAILY_SENT.map((sent, i) => ({
    date: dayKey("2026-09-01", i),
    sent,
    opened: Math.round(sent * 0.6),
    clicked: Math.round(sent * 0.17),
    replied: Math.round(sent * 0.1),
    bounced: Math.round(sent * 0.025),
  }));
}

export function forecastFrom(daily: DailyPoint[], days = 9): Array<{ date: string; sent: number }> {
  if (daily.length === 0) return [];
  const recent = daily.slice(-7).filter((d) => d.sent > 0);
  const avg = recent.length ? recent.reduce((a, d) => a + d.sent, 0) / recent.length : 0;
  const last = daily[daily.length - 1].date;
  return Array.from({ length: days }, (_, i) => {
    const t = (i + 1) / (days + 1);
    const shape = Math.sin(Math.PI * t) * 1.4 + 0.2;
    return { date: dayKey(last, i + 1), sent: Math.round(avg * shape) };
  });
}

function demoForecast(): Array<{ date: string; sent: number }> {
  const curve = [40, 140, 260, 300, 290, 230, 140, 60, 20];
  return curve.map((sent, i) => ({ date: dayKey("2026-09-22", i), sent }));
}

const LEAD_NAMES: Array<[string, string, string, string]> = [
  ["Amelia Whitfield", "amelia.whitfield@northwindlogistics.com", "Northwind Logistics", "VP Operations"],
  ["Lars Nyberg", "lars@baltichaul.eu", "Baltic Haul", "Head of Procurement"],
  ["Sofia Marchetti", "s.marchetti@portoverde.it", "Porto Verde Freight", "Procurement Director"],
  ["Tomasz Kowalski", "tkowalski@vistulacargo.pl", "Vistula Cargo", "Supply Chain Manager"],
  ["Hannah Becker", "h.becker@rheinlogistik.de", "Rhein Logistik", "COO"],
  ["Pieter de Vries", "pieter@lowlandsfreight.nl", "Lowlands Freight", "Head of Operations"],
  ["Ines Moreau", "ines.moreau@seinetransit.fr", "Seine Transit", "Procurement Lead"],
  ["Oliver Grant", "o.grant@thamesport.co.uk", "Thames Port Logistics", "VP Supply Chain"],
  ["Elena Petrova", "elena@danubeshipping.com", "Danube Shipping", "Director of Procurement"],
  ["Mateo Alvarez", "mateo@iberiacargo.es", "Iberia Cargo", "Operations Director"],
];

export function demoCampaignDetail(id: string): HeadCampaignDetail | null {
  const card = DEMO_HEAD_CAMPAIGNS.find((c) => c.id === id);
  if (!card) return null;
  const isMain = card.id === "900001";
  const scale = isMain ? 1 : card.done / 6120;
  const s = (n: number) => Math.max(0, Math.round(n * scale));
  const daily = demoDaily().map((d) => ({ date: d.date, sent: s(d.sent), opened: s(d.opened), clicked: s(d.clicked), replied: s(d.replied), bounced: s(d.bounced) }));
  return {
    card: isMain ? { ...card, owner: "Marcus Hale" } : card,
    totals: isMain
      ? { contacted: 6120, uniqueReplied: 486, uniqueRepliedOoo: 486, positive: 0, meetings: 12, sent: 6120, opened: 3420, clicked: 1020, replied: 486, bounced: 74, signups: 0 }
      : { contacted: card.done, uniqueReplied: card.replies, uniqueRepliedOoo: card.replies, positive: card.positive, meetings: card.meetings, sent: card.done, opened: card.opens, clicked: Math.round(card.opens * 0.3), replied: card.replies, bounced: card.bounces, signups: 0 },
    daily,
    prediction: isMain ? demoForecast() : forecastFrom(daily),
    steps: [
      { step: 1, label: "Intro email", sent: s(1100), opened: s(600), replied: s(300), bounced: s(40) },
      { step: 2, label: "Value add", sent: s(1100), opened: s(620), replied: s(250), bounced: s(30) },
      { step: 3, label: "Case study", sent: s(950), opened: s(400), replied: s(120), bounced: s(20) },
      { step: 4, label: "Follow up", sent: s(550), opened: s(180), replied: s(60), bounced: s(15) },
    ],
    senderHealth: { score: 10, total: 10, banned: 0, healthy: true, active: 1 },
    leadStats: isMain ? { total: 2000, contacted: 1560, inProgress: 358, bounced: 24, unsubscribed: 18 } : { total: card.leads, contacted: Math.round(card.leads * 0.78), inProgress: Math.round(card.leads * 0.18), bounced: card.bounces, unsubscribed: card.unsubscribed },
    leadQuality: [
      { label: "Qualified", value: 73, color: "#22C55E" },
      { label: "Needs Nurture", value: 1485, color: "#A78BFA" },
      { label: "Not a Fit", value: 442, color: "#F97316" },
      { label: "Unreachable", value: 24, color: "#EC4899" },
      { label: "To Be Contacted", value: 976, color: "#CBD5E1" },
    ],
    leads: LEAD_NAMES.map(([name, email, company, title], i) => ({
      name, email, company, title,
      status: ["In progress", "Completed", "Replied", "Not started", "In progress"][i % 5],
      step: (i % 4) + 1, opened: i % 3 !== 0, replied: i % 4 === 2,
    })),
    angles: [
      { signal: "Hiring in procurement", angle: "Scaling the team means more supplier sprawl — lead with consolidation.", accounts: 142, replyRate: 11.4 },
      { signal: "Recent funding", angle: "New capital, new targets — position faster time-to-value.", accounts: 64, replyRate: 9.8 },
      { signal: "Expansion into new regions", angle: "Cross-border complexity — anchor on compliance tracking.", accounts: 88, replyRate: 8.6 },
      { signal: "Leadership change", angle: "New VP Operations — offer a 90-day benchmark review.", accounts: 37, replyRate: 12.9 },
    ],
    sequences: [
      { step: 1, delayDays: 0, subject: "{{company_name}} + faster procurement cycles", body: "Hi {{first_name}},\n\nNoticed {{company_name}} is expanding across EMEA. Teams like yours cut procurement cycle time by 30% with a single view of suppliers.\n\nWorth a quick chat?" },
      { step: 2, delayDays: 3, subject: "Re: {{company_name}} + faster procurement cycles", body: "Hi {{first_name}},\n\nSharing a short teardown of how a logistics team your size consolidated 40 supplier tools into one workflow." },
      { step: 3, delayDays: 4, subject: "How Northwind cut supplier onboarding to 2 days", body: "Hi {{first_name}},\n\nA quick case study you might find useful — Northwind Logistics went from 3 weeks to 2 days for supplier onboarding." },
      { step: 4, delayDays: 5, subject: "Should I close the loop?", body: "Hi {{first_name}},\n\nI haven't heard back, so I'll assume timing isn't right. Happy to reconnect next quarter." },
    ],
    settings: { timezone: "Europe/London (GMT+1)", days: "Mon – Fri", window: "09:00 – 17:00", dailyLimit: 400, mailboxes: ["marcus@harvin.ai"], trackOpens: true, stopOnReply: true },
  };
}

export type HeadTemplateRow = {
  id: string;
  name: string;
  preview: string;
  subject: string;
  body: string;
  channel: "email" | "linkedin" | "call";
  category: string;
  persona: string;
  segment: string;
  client: string;
  author: string;
  used: number;
  status: "Active" | "Draft" | "Archived";
  updatedAt: string;
  featured?: boolean;
  starred?: boolean;
  highPerforming?: boolean;
  tags: string[];
  mine?: boolean;
  shared?: boolean;
};

export const TEMPLATE_CATEGORIES = ["Introduction", "Follow up", "Re-engagement", "Meeting request", "Nurture", "Breakup"];

const T = (r: Partial<HeadTemplateRow> & Pick<HeadTemplateRow, "id" | "name" | "preview" | "category" | "persona">): HeadTemplateRow => ({
  subject: r.name, body: r.preview, channel: "email", segment: "SaaS", client: "Harvin", author: "Deepa Krishnan", used: 10,
  status: "Active", updatedAt: "2026-08-20", tags: [], ...r,
});

export const DEMO_HEAD_TEMPLATES: HeadTemplateRow[] = [
  T({ id: "t1", name: "Intro – SaaS Founder (Seed)", preview: "Hi {{first_name}},\nCame across {{company_name}} and loved what…", category: "Introduction", persona: "Founder", segment: "SaaS", author: "Deepa Krishnan", used: 64, updatedAt: "2026-09-05", featured: true, starred: true, highPerforming: true, tags: ["Introduction", "Founder", "SaaS"], mine: true }),
  T({ id: "t2", name: "Meeting Request – Product Fit", preview: "Hi {{first_name}},\nI wanted to share a few ideas on how {{company_name}}…", category: "Meeting request", persona: "VP Sales", segment: "Mid-market", author: "Rohan Mehta", used: 38, updatedAt: "2026-08-28", featured: true, tags: ["Meeting request", "VP Sales", "Mid-market"], shared: true }),
  T({ id: "t3", name: "LinkedIn – Connection (Personalised)", preview: "Hi {{first_name}},\nNoticed you're working on {{use_case}}. Would love to…", channel: "linkedin", category: "Introduction", persona: "Operator", segment: "SaaS", author: "Priya Sharma", used: 51, updatedAt: "2026-08-20", featured: true, tags: ["Introduction", "Operator", "SaaS"], shared: true }),
  T({ id: "t4", name: "Follow up – No response (1)", preview: "Just circling back on my previous email...", category: "Follow up", persona: "Founder", used: 42, updatedAt: "2026-09-05", mine: true }),
  T({ id: "t5", name: "Breakup – Last attempt", preview: "I'll close the loop here...", category: "Breakup", persona: "VP Sales", used: 18, updatedAt: "2026-09-03" }),
  T({ id: "t6", name: "Event follow up", preview: "Great meeting you at {{event_name}}...", category: "Follow up", persona: "Enterprise", segment: "Enterprise", used: 27, updatedAt: "2026-09-01", shared: true }),
  T({ id: "t7", name: "LinkedIn – Value add", preview: "Saw your post on {{topic}}...", channel: "linkedin", category: "Nurture", persona: "Operator", used: 35, updatedAt: "2026-08-30" }),
  T({ id: "t8", name: "Cold call script – Day 1", preview: "Hi, this is {{your_name}} from {{company}}...", channel: "call", category: "Introduction", persona: "SMB", segment: "SMB", used: 14, status: "Draft", updatedAt: "2026-08-28", mine: true }),
  T({ id: "t9", name: "Intro – RevOps Leader", preview: "Hi {{first_name}}, RevOps teams like {{company_name}}'s usually…", category: "Introduction", persona: "RevOps", used: 22, updatedAt: "2026-08-26", mine: true }),
  T({ id: "t10", name: "Intro – CISO (Security Infra)", preview: "Hi {{first_name}}, most security teams we speak with…", category: "Introduction", persona: "CISO", segment: "Enterprise", used: 19, updatedAt: "2026-08-24" }),
  T({ id: "t11", name: "Intro – Procurement Head", preview: "Hi {{first_name}}, procurement leaders at logistics firms…", category: "Introduction", persona: "Procurement", segment: "Logistics", used: 31, updatedAt: "2026-08-22", shared: true, starred: true }),
  T({ id: "t12", name: "Intro – Fintech CFO", preview: "Hi {{first_name}}, finance teams scaling as fast as {{company_name}}…", category: "Introduction", persona: "CFO", segment: "Fintech", used: 12, updatedAt: "2026-08-19" }),
  T({ id: "t13", name: "Intro – AI Startup Founder", preview: "Hi {{first_name}}, congrats on the recent launch…", category: "Introduction", persona: "Founder", segment: "AI", used: 24, updatedAt: "2026-08-17", mine: true }),
  T({ id: "t14", name: "Follow up – Case study", preview: "Thought this case study might be relevant…", category: "Follow up", persona: "VP Sales", used: 29, updatedAt: "2026-08-16", shared: true, starred: true }),
  T({ id: "t15", name: "Follow up – Pricing question", preview: "Following up on the pricing question you raised…", category: "Follow up", persona: "Founder", used: 11, updatedAt: "2026-08-14", mine: true }),
  T({ id: "t16", name: "Follow up – After demo", preview: "Thanks for the time today — recap below…", category: "Follow up", persona: "Enterprise", segment: "Enterprise", used: 33, updatedAt: "2026-08-12", shared: true }),
  T({ id: "t17", name: "Follow up – Bump", preview: "Bumping this to the top of your inbox…", category: "Follow up", persona: "Operator", used: 21, updatedAt: "2026-08-10", shared: true }),
  T({ id: "t18", name: "Re-engagement – Quarter start", preview: "New quarter, new priorities — worth revisiting?", category: "Re-engagement", persona: "VP Sales", used: 16, updatedAt: "2026-08-09", shared: true }),
  T({ id: "t19", name: "Re-engagement – Product update", preview: "We just shipped {{feature}} — thought of you…", category: "Re-engagement", persona: "Operator", used: 13, updatedAt: "2026-08-08" }),
  T({ id: "t20", name: "Re-engagement – Lost deal", preview: "It's been a few months since we last spoke…", category: "Re-engagement", persona: "Enterprise", segment: "Enterprise", used: 9, updatedAt: "2026-08-06" }),
  T({ id: "t21", name: "Re-engagement – Champion moved", preview: "Saw {{champion}} moved on — who's leading {{area}} now?", category: "Re-engagement", persona: "RevOps", used: 7, updatedAt: "2026-08-05", status: "Draft" }),
  T({ id: "t22", name: "Meeting Request – 15 min intro", preview: "Would a 15-minute intro next week work?", category: "Meeting request", persona: "Founder", used: 40, updatedAt: "2026-08-04", shared: true, starred: true }),
  T({ id: "t23", name: "Meeting Request – Demo invite", preview: "Happy to show you how {{company_name}} could…", category: "Meeting request", persona: "VP Sales", used: 26, updatedAt: "2026-08-03", shared: true }),
  T({ id: "t24", name: "Meeting Request – Exec briefing", preview: "Inviting you to a 20-minute executive briefing…", category: "Meeting request", persona: "Enterprise", segment: "Enterprise", used: 15, updatedAt: "2026-08-02", shared: true }),
  T({ id: "t25", name: "Meeting Request – Calendar link", preview: "Here's my calendar if it's easier: {{link}}", category: "Meeting request", persona: "SMB", segment: "SMB", used: 20, updatedAt: "2026-08-01" }),
  T({ id: "t26", name: "Nurture – Monthly insights", preview: "Three things we learned from 200 outbound teams…", category: "Nurture", persona: "Operator", used: 10, updatedAt: "2026-07-30", shared: true }),
  T({ id: "t27", name: "Nurture – Benchmark report", preview: "Sharing our latest SDR benchmark report…", category: "Nurture", persona: "VP Sales", used: 8, updatedAt: "2026-07-28", status: "Archived" }),
  T({ id: "t28", name: "Breakup – Permission to close", preview: "Should I close your file for now?", category: "Breakup", persona: "Founder", used: 12, updatedAt: "2026-07-26", status: "Archived" }),
];
