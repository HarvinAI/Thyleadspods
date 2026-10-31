export type Intent = "High" | "Medium" | "Low";
export type AccountStatus = "In Outreach" | "New" | "Meeting Booked" | "Not Started" | "Nurturing";

export type HeadAccount = {
  domain: string;
  name: string;
  industry: string;
  intent: Intent;
  status: AccountStatus;
  sdr: string;
  campaign: string;
  lastActivity: string;
  lastActivityRecent: boolean;
  employees: string;
  headquarters: string;
  tags: string[];
  leads: number;
  isNew: boolean;
  projectId: string;
  signals: Array<{ kind: "Hiring" | "Funding" | "Tech Stack" | "Expansion" | "Layoffs"; text: string; when: string }>;
  score: number;
};

export const DEMO_ACCOUNT_TOTALS = { total: 1200, withLeads: 840, highIntent: 72, meetingsBooked: 94, newAccounts: 120, totalDelta: 12, highIntentDelta: 28 };

export const DEMO_ACCOUNTS: HeadAccount[] = [
  { domain: "airbnb.com", name: "Airbnb", industry: "Hospitality", intent: "High", status: "In Outreach", sdr: "Priya Sharma", campaign: "Q3 Outbound", lastActivity: "2 hours ago", lastActivityRecent: true, employees: "5,001 – 10,000", headquarters: "San Francisco, CA", tags: ["Enterprise", "US", "High Growth"], leads: 24, isNew: false, projectId: "", score: 92,
    signals: [{ kind: "Hiring", text: "12 new roles in Sales", when: "3 days ago" }, { kind: "Funding", text: "Raised $300M", when: "2 weeks ago" }, { kind: "Tech Stack", text: "Adopted HubSpot", when: "1 week ago" }] },
  { domain: "openai.com", name: "OpenAI", industry: "Technology", intent: "High", status: "New", sdr: "Rohan Mehta", campaign: "AI Outreach", lastActivity: "5 hours ago", lastActivityRecent: true, employees: "1,001 – 5,000", headquarters: "San Francisco, CA", tags: ["Enterprise", "AI"], leads: 18, isNew: true, projectId: "", score: 88,
    signals: [{ kind: "Hiring", text: "40 new roles in GTM", when: "1 week ago" }, { kind: "Funding", text: "Raised $6.6B", when: "3 weeks ago" }] },
  { domain: "microsoft.com", name: "Microsoft", industry: "Technology", intent: "Medium", status: "In Outreach", sdr: "Ananya Rao", campaign: "Enterprise Q3", lastActivity: "1 day ago", lastActivityRecent: false, employees: "10,001+", headquarters: "Redmond, WA", tags: ["Enterprise", "US"], leads: 31, isNew: false, projectId: "", score: 64,
    signals: [{ kind: "Tech Stack", text: "Expanded Azure AI offerings", when: "2 weeks ago" }] },
  { domain: "maersk.com", name: "Maersk", industry: "Logistics", intent: "High", status: "Meeting Booked", sdr: "Deepta Singh", campaign: "Logistics Target Profile", lastActivity: "1 day ago", lastActivityRecent: false, employees: "10,001+", headquarters: "Copenhagen, Denmark", tags: ["Enterprise", "EMEA"], leads: 14, isNew: false, projectId: "", score: 81,
    signals: [{ kind: "Expansion", text: "New hub in Rotterdam", when: "1 week ago" }, { kind: "Hiring", text: "25 roles in operations", when: "2 weeks ago" }] },
  { domain: "stripe.com", name: "Stripe", industry: "Fintech", intent: "Medium", status: "In Outreach", sdr: "Karan Malhotra", campaign: "Fintech GTM", lastActivity: "2 days ago", lastActivityRecent: false, employees: "5,001 – 10,000", headquarters: "San Francisco, CA", tags: ["Fintech", "US"], leads: 12, isNew: false, projectId: "", score: 58,
    signals: [{ kind: "Hiring", text: "15 new roles in Sales", when: "1 week ago" }] },
  { domain: "amazon.com", name: "Amazon", industry: "E-commerce", intent: "Low", status: "Not Started", sdr: "", campaign: "", lastActivity: "2 days ago", lastActivityRecent: false, employees: "10,001+", headquarters: "Seattle, WA", tags: ["Enterprise"], leads: 6, isNew: true, projectId: "", score: 22, signals: [] },
  { domain: "salesforce.com", name: "Salesforce", industry: "SaaS", intent: "High", status: "In Outreach", sdr: "Priya Sharma", campaign: "SaaS Leaders", lastActivity: "3 days ago", lastActivityRecent: false, employees: "10,001+", headquarters: "San Francisco, CA", tags: ["SaaS", "US"], leads: 20, isNew: false, projectId: "", score: 79,
    signals: [{ kind: "Funding", text: "Acquired Own Company", when: "3 weeks ago" }, { kind: "Hiring", text: "30 roles in AI", when: "1 week ago" }] },
  { domain: "accenture.com", name: "Accenture", industry: "Consulting", intent: "Medium", status: "Not Started", sdr: "", campaign: "", lastActivity: "3 days ago", lastActivityRecent: false, employees: "10,001+", headquarters: "Dublin, Ireland", tags: ["Enterprise"], leads: 9, isNew: true, projectId: "", score: 47, signals: [] },
  { domain: "deloitte.com", name: "Deloitte", industry: "Consulting", intent: "Low", status: "Nurturing", sdr: "Rohan Mehta", campaign: "", lastActivity: "4 days ago", lastActivityRecent: false, employees: "10,001+", headquarters: "London, UK", tags: ["Enterprise", "EMEA"], leads: 11, isNew: false, projectId: "", score: 28, signals: [] },
  { domain: "tesla.com", name: "Tesla", industry: "Automotive", intent: "High", status: "In Outreach", sdr: "Ananya Rao", campaign: "EV Campaign", lastActivity: "4 days ago", lastActivityRecent: false, employees: "10,001+", headquarters: "Austin, TX", tags: ["Enterprise", "US"], leads: 16, isNew: false, projectId: "", score: 76,
    signals: [{ kind: "Expansion", text: "New Gigafactory announced", when: "2 weeks ago" }] },
];

export const DEMO_SDR_OPTIONS = ["Priya Sharma", "Rohan Mehta", "Ananya Rao", "Deepta Singh", "Karan Malhotra"];

export const DEMO_DETAIL = {
  name: "Acme Corp",
  domain: "acmecorp.com",
  location: "San Francisco, CA, USA",
  industry: "Technology",
  employees: "1,001 – 5,000 employees",
  description: "Acme Corp is a global software company providing cloud infrastructure and security solutions for enterprise businesses.",
  fitScore: 82,
  intentScore: 92,
  intentDelta: 28,
  engagement: "High",
  lastActivity: "2 days ago",
  lastActivityWhat: "Website visit (Pricing)",
  priority: "High",
  signals: [
    { text: "Raised $300M in Series D", when: "2 weeks ago", strength: "High", color: "#22C55E" },
    { text: "Hiring 20+ roles in Sales", when: "1 week ago", strength: "High", color: "#22C55E" },
    { text: "Adopted Snowflake", when: "3 weeks ago", strength: "Medium", color: "#94A3B8" },
    { text: "Visited pricing page (5 times)", when: "2 days ago", strength: "High", color: "#F97316" },
    { text: "Mentioned expansion to APAC", when: "3 weeks ago", strength: "Medium", color: "#F97316" },
  ],
  contactsTotal: 24,
  contacts: [
    { name: "Niall Lindqvist", title: "VP of Sales", email: "niall.lindqvist@acmecorp.com", primary: true },
    { name: "Leila Rahman", title: "Director of Marketing", email: "leila.rahman@acmecorp.com", primary: false },
    { name: "James Turner", title: "Head of IT", email: "james.turner@acmecorp.com", primary: false },
  ],
  snapshot: [
    ["Account Owner", "Marcus Hale"],
    ["Account Status", "In Outreach"],
    ["Account Executive", "Deeksha Shetty"],
    ["Annual Revenue", "$500M – $1B"],
    ["Enrichment Source", "ZoomInfo, LinkedIn"],
    ["Last Enriched", "Sep 10, 2026"],
  ] as Array<[string, string]>,
  activity: [
    { icon: "web", text: "Visited pricing page" },
    { icon: "mail", text: "Niall Lindqvist viewed email (Q3 Outreach)" },
    { icon: "job", text: "Company posted a hiring role" },
    { icon: "news", text: "Mentioned in news: Expansion to APAC" },
    { icon: "event", text: "Attended our webinar", sub: "2 weeks ago" },
  ],
  news: [
    { date: "Aug 15, 2026", title: "Appoints new VP of Revenue", url: "" },
    { date: "Jul 30, 2026", title: "Launches new reporting and analytics features", url: "" },
  ],
  campaigns: [
    { name: "EMEA Logistics — Q3", sub: "Since Aug 12, 2026", status: "Active" },
    { name: "North America Expansion", sub: "Starts Sep 20, 2026", status: "Planning" },
    { name: "Competitive Switch", sub: "Paused on Aug 28, 2026", status: "Paused" },
  ],
  notes: [
    { author: "Deepa Krishnan", when: "Sep 12, 2026, 4:30 PM", body: "Niall seemed very interested in our AI-driven outreach. Follow up next week with case studies." },
  ],
  notesTotal: 4,
};

export type SignalCat = "Funding" | "Hiring" | "Scaling & Expansion" | "M&A" | "Firing";

export const SIGNAL_CAT_COLOR: Record<SignalCat, string> = {
  Funding: "#F97316", Hiring: "#3B82F6", "Scaling & Expansion": "#22C55E", "M&A": "#A78BFA", Firing: "#EF4444",
};

export const DEMO_SIGNAL_TILES: Array<{ cat: SignalCat; score: number; accounts: number; news: number; delta: number }> = [
  { cat: "Funding", score: 30, accounts: 13, news: 13, delta: 25 },
  { cat: "Hiring", score: 20, accounts: 17, news: 17, delta: 12 },
  { cat: "Scaling & Expansion", score: 15, accounts: 11, news: 11, delta: 8 },
  { cat: "M&A", score: 25, accounts: 7, news: 7, delta: 19 },
  { cat: "Firing", score: -10, accounts: 13, news: 13, delta: -5 },
];

export type SignalNews = { company: string; domain: string; title: string; cats: SignalCat[]; intent: "High Intent" | "Medium Intent"; source: string; date: string; score: number; url: string };

export const DEMO_TOP_NEWS: SignalNews[] = [
  { company: "Northwind Logistics", domain: "northwindlogistics.com", title: "Northwind Logistics raises $10M Series B to expand across United Kingdom", cats: ["Funding"], intent: "High Intent", source: "Sifted", date: "Sep 9, 2026", score: 17, url: "" },
  { company: "Thornbury Health", domain: "thornburyhealth.com", title: "Thornbury Health raises $26M Series B to expand across Switzerland", cats: ["Funding"], intent: "High Intent", source: "Reuters", date: "Sep 8, 2026", score: 17, url: "" },
  { company: "Beacon Health", domain: "beaconhealth.net", title: "Beacon Health raises $34M Series B to expand across Canada", cats: ["Funding"], intent: "High Intent", source: "TechCrunch", date: "Sep 6, 2026", score: 31, url: "" },
  { company: "Fernway Logistics", domain: "fernwaylogistics.com", title: "Fernway Logistics names new Chief Operating Officer", cats: ["Hiring"], intent: "Medium Intent", source: "LinkedIn", date: "Sep 5, 2026", score: 11, url: "" },
  { company: "Rowan Health", domain: "rowanhealth.ai", title: "Rowan Health plans 55 new hires across operations and sales", cats: ["Hiring"], intent: "High Intent", source: "Sifted", date: "Sep 4, 2026", score: 42, url: "" },
];

export const DEMO_NEWS_MIX: Array<{ cat: SignalCat; count: number; pct: number }> = [
  { cat: "Funding", count: 13, pct: 27 },
  { cat: "Hiring", count: 17, pct: 35 },
  { cat: "Scaling & Expansion", count: 11, pct: 23 },
  { cat: "M&A", count: 7, pct: 15 },
  { cat: "Firing", count: 0, pct: 0 },
];

export type RankedAccount = { name: string; domain: string; score: number; cats: SignalCat[]; evidence: string; amount?: string; source: string; date: string };

export const DEMO_RANKED: RankedAccount[] = [
  { name: "Rowan Health", domain: "rowanhealth.ai", score: 42, cats: ["Funding", "Hiring", "M&A"], evidence: "Rowan Health plans 55 new hires across operations and sales", source: "Sifted", date: "Sep 9, 2026" },
  { name: "Ashgrove Logistics", domain: "ashgrovelogistics.com", score: 36, cats: ["Funding", "Hiring", "Scaling & Expansion"], evidence: "Ashgrove Logistics opens second distribution hub in France", source: "Reuters", date: "Sep 9, 2026" },
  { name: "Beacon Health", domain: "beaconhealth.net", score: 31, cats: ["Funding", "M&A"], evidence: "Beacon Health raises $34M Series B to expand across Canada", amount: "$34M", source: "Reuters", date: "Sep 3, 2026" },
  { name: "Brightwater Logistics", domain: "brightwaterlogistics.co.uk", score: 28, cats: ["Funding", "Hiring"], evidence: "Brightwater Logistics plans 25 new hires across operations and sales", source: "Sifted", date: "Sep 3, 2026" },
  { name: "Vantage Logistics", domain: "vantagelogistics.net", score: 28, cats: ["Hiring", "Scaling & Expansion"], evidence: "Vantage Logistics plans 33 new hires across operations and sales", source: "City AM", date: "Aug 30, 2026" },
  { name: "Verdant Health", domain: "verdanthealth.org", score: 28, cats: ["Hiring", "Scaling & Expansion"], evidence: "Verdant Health opens a new clinic network in Ontario", source: "Reuters", date: "Aug 28, 2026" },
];
