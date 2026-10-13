export const CALL_OUTCOMES = [
  "Connected",
  "Left Voicemail",
  "No Answer",
  "Not Interested",
  "Meeting Booked",
  "Call Back Later",
  "Wrong Number",
  "Gatekeeper",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const QUICK_OUTCOMES: CallOutcome[] = ["Connected", "Left Voicemail", "No Answer", "Not Interested", "Meeting Booked"];

export const NOT_INTERESTED_REASONS = [
  "Already using a similar tool",
  "Not interested right now",
  "No budget",
  "Not the right person",
  "Do not need it",
  "Call back later",
  "Other",
] as const;

export type QueueIntent = "High Intent" | "Priority" | "Normal";

export type QueueContact = {
  id: string;
  name: string;
  title: string;
  company: string;
  domain: string;
  email: string;
  phone: string;
  linkedin: string;
  client: string;
  projectId: string;
  intent: QueueIntent;
  why: string;
  industry: string;
  employees: string;
  country: string;
  sample?: boolean;
};

export type SdrCallRow = {
  id: string;
  callId: string;
  name: string;
  number: string;
  company: string;
  title: string;
  at: string | null;
  durationSec: number;
  answered: boolean;
  outcome: string;
  reason: string;
  recording: string;
  direction: "in" | "out";
  notes: string;
};

export function classifyOutcome(c: { answered: boolean; outcome: string }): "Connected" | "Unanswered" | "Voicemail" | "Wrong Number" | "Others" {
  const o = (c.outcome || "").toLowerCase();
  if (o.includes("voicemail")) return "Voicemail";
  if (o.includes("wrong")) return "Wrong Number";
  if (o === "no answer") return "Unanswered";
  if (o.includes("gatekeeper")) return "Others";
  if (c.answered || o === "connected" || o.includes("meeting") || o.includes("not interested") || o.includes("call back")) return "Connected";
  return "Unanswered";
}

export const DEMO_QUEUE: QueueContact[] = [
  { id: "demo-q-1", name: "Sneha Kapoor", title: "CTO", company: "Globex", domain: "globex.com", email: "sneha@globex.com", phone: "", linkedin: "", client: "", projectId: "", intent: "High Intent", why: "Opened your last email 3 times", industry: "SaaS", employees: "500-1,000 employees", country: "India", sample: true },
  { id: "demo-q-2", name: "Arjun Nair", title: "Head of Growth", company: "Razorpay", domain: "razorpay.com", email: "arjun@razorpay.com", phone: "", linkedin: "", client: "", projectId: "", intent: "Priority", why: "Follow-up due today", industry: "Fintech", employees: "1,000-5,000 employees", country: "India", sample: true },
  { id: "demo-q-3", name: "Priya Sharma", title: "VP Marketing", company: "Databricks", domain: "databricks.com", email: "priya@databricks.com", phone: "", linkedin: "", client: "", projectId: "", intent: "Normal", why: "New in sequence", industry: "Data & AI", employees: "5,000+ employees", country: "United States", sample: true },
  { id: "demo-q-4", name: "Mark Lee", title: "Sales Director", company: "Stripe", domain: "stripe.com", email: "mark@stripe.com", phone: "", linkedin: "", client: "", projectId: "", intent: "High Intent", why: "Replied to your campaign", industry: "Payments", employees: "5,000+ employees", country: "United States", sample: true },
  { id: "demo-q-5", name: "John Carter", title: "Head of RevOps", company: "Notion", domain: "notion.so", email: "john@notion.so", phone: "", linkedin: "", client: "", projectId: "", intent: "Normal", why: "Account showing hiring signals", industry: "Productivity", employees: "500-1,000 employees", country: "United States", sample: true },
];

export const DEMO_SUMMARY: string[] = [
  "Opened your last email 3 times in the past week, most recently yesterday.",
  "The account is hiring for revenue operations roles, a sign the sales team is scaling.",
  "Already uses a CRM and a sales engagement tool, so position the product as complementary.",
  "No previous call on record. This is a first conversation.",
];

export const DEFAULT_SCRIPT = `Hi {{first_name}}, this is {{sender_name}} calling. Did I catch you at a bad time?

I'll be brief. I work with teams like {{company_name}} who are trying to book more qualified meetings without adding headcount.

Most heads of sales I speak with tell me their reps spend too much time researching and too little time talking to buyers. Is that something you're seeing as well?

[If yes] We help by putting account signals, email engagement and call history in one place so every call starts warm. Would it be worth 20 minutes next week to see how that would work for {{company_name}}?

[If not now] Totally fair. What would need to change for this to become a priority? Could I send a short note and check back in a few weeks?

[Objection: already using a tool] Makes sense. Most of our customers did too. What do you like most about it, and where does it fall short?`;

export function demoSdrCalls(): SdrCallRow[] {
  const people: Array<[string, string, string]> = [
    ["Rohan Mehta", "Acme Corp", "VP Sales"], ["Sneha Kapoor", "Globex", "CTO"], ["Arjun Nair", "Razorpay", "Head of Growth"],
    ["Priya Sharma", "Databricks", "VP Marketing"], ["Mark Lee", "Stripe", "Sales Director"], ["John Carter", "Notion", "Head of RevOps"],
    ["Amelia Whitfield", "Northwind Logistics", "COO"], ["Tomas Lindqvist", "Cobalt Systems", "CIO"],
  ];
  const outcomes = ["Connected", "No Answer", "Left Voicemail", "Connected", "Not Interested", "No Answer", "Meeting Booked", "No Answer", "Wrong Number", "No Answer"];
  const reasons = [...NOT_INTERESTED_REASONS];
  const now = Date.now();
  const rows: SdrCallRow[] = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let day = 0; day < 60; day++) {
    const count = day === 0 ? 5 : Math.round(4 + rnd() * 6 + (day % 7 < 2 ? -3 : 0));
    for (let i = 0; i < Math.max(0, count); i++) {
      const [name, company, title] = people[(day * 3 + i) % people.length];
      const outcome = outcomes[Math.floor(rnd() * outcomes.length)];
      const answered = ["Connected", "Not Interested", "Meeting Booked"].includes(outcome);
      const start = new Date(now - day * 86_400_000);
      start.setHours(9 + ((i * 2) % 9), Math.floor(rnd() * 59), 0, 0);
      if (start.getTime() > now) start.setTime(now - (i + 1) * 23 * 60_000);
      rows.push({
        id: `demo-${day}-${i}`,
        callId: `demo-${day}-${i}`,
        name,
        number: `+91 98${String(100000000 + ((day * 7919 + i * 104729) % 899999999)).slice(0, 8)}`,
        company,
        title,
        at: start.toISOString(),
        durationSec: answered ? Math.round(90 + rnd() * 600) : 0,
        answered,
        outcome,
        reason: outcome === "Not Interested" ? reasons[Math.floor(rnd() * reasons.length)] : "",
        recording: "",
        direction: "out",
        notes: "",
      });
    }
  }
  return rows.sort((a, b) => Date.parse(b.at || "") - Date.parse(a.at || ""));
}
