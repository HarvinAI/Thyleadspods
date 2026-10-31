import { DEMO_AES, DEMO_CAMPAIGNS, DEMO_SDRS } from "@/lib/enterprise/head-demo";

export type AeDecision = "accepted" | "rejected" | "pending";
export type MeetingStatusLabel = "Accepted" | "Rejected" | "Held" | "Scheduled" | "No-show";

export type HeadMeeting = {
  key: string;
  projectId: string;
  detailId: string;
  real: boolean;
  at: number;
  prospect: string;
  company: string;
  email: string;
  title: string;
  sdr: string;
  campaign: string;
  ae: string;
  aeEmail: string;
  decision: AeDecision;
  held: boolean;
  noShow: boolean;
  notes: string;
  reason: string;
  noteLog: Array<{ by: string; text: string; at: number }>;
  cancelled?: boolean;
};

export type Interaction = {
  kind: "email" | "linkedin" | "call" | "meeting" | "note";
  at: number;
  title: string;
  body: string;
  by: string;
};

const PROSPECTS: Array<[string, string, string]> = [
  ["Rohit Mehta", "CloudCo", "VP Engineering"], ["Neha Verma", "Nimbus Inc", "Head of IT"], ["Amit Shah", "Acme Corp", "CTO"],
  ["Sneha Iyer", "Thyleads", "Director of Sales"], ["Karan Bansal", "InnovateTech", "VP Platform"], ["Pooja Sinha", "Unicloud", "Head of Security"],
  ["Arjun Rao", "DataSphere", "CIO"], ["Meera Kapoor", "Zenith Corp", "VP Operations"], ["Vikram Desai", "Orbitly", "Head of Infra"],
  ["Ishita Bose", "Ledgerline", "Director of IT"], ["Rahul Menon", "Stackwell", "VP Engineering"], ["Tanvi Joshi", "Quantix", "Head of DevOps"],
  ["Siddharth Gupta", "Brightpath", "CTO"], ["Anjali Nair", "Corelink", "VP Technology"], ["Manish Verma", "Northwind", "Head of Procurement"],
  ["Divya Pillai", "Helix Labs", "Director of Platform"], ["Harsh Agarwal", "Vertexa", "VP Infrastructure"], ["Kavya Reddy", "Peakflow", "Head of IT Ops"],
  ["Nikhil Jain", "Arcadia", "CISO"], ["Ritu Malhotra", "Blueshift", "VP Engineering"], ["Saurabh Das", "Lumina", "Head of Cloud"],
];

const ACCEPT_NOTES = ["Discovery call", "Demo scheduled", "Good discussion", "Technical deep dive", "Customer intro", "Pricing walkthrough", "Next steps agreed"];

const REJECT_PLAN: Array<{ reason: string; note: string }> = [
  { reason: "Not enough business pain", note: "Not enough pain" },
  { reason: "Not enough business pain", note: "Not enough pain" },
  { reason: "Not enough business pain", note: "Not enough pain" },
  { reason: "Not enough business pain", note: "Not enough pain" },
  { reason: "Wrong persona", note: "Wrong persona" },
  { reason: "Wrong persona", note: "Wrong persona" },
  { reason: "No buying intent", note: "No buying intent" },
  { reason: "Outside Target Profile", note: "Outside Target Profile" },
];

const DAY = 86_400_000;
const HOURS = [9.5, 11, 13, 15, 10, 12.5, 16, 11];

function slot(dayOffset: number, i: number): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const h = HOURS[i % HOURS.length];
  return d.getTime() + dayOffset * DAY + Math.round(h * 60) * 60_000;
}

function emailFor(name: string, company: string): string {
  const first = name.split(" ")[0].toLowerCase();
  return `${first}@${company.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`;
}

export function demoMeetings(): HeadMeeting[] {
  const rows: HeadMeeting[] = [];
  const sdrs = DEMO_SDRS.map((s) => s.name);
  let rejected = 0;
  for (let i = 0; i < 42; i++) {
    const future = i < 6;
    const dayOffset = future ? 1 + Math.floor(i / 2) + (i % 2) : -(1 + Math.floor((i - 6) * 0.7));
    const [prospect, company, title] = PROSPECTS[i % PROSPECTS.length];
    const sdr = sdrs[(i * 3) % sdrs.length];
    const ae = DEMO_AES[(i * 5) % DEMO_AES.length];
    const campaign = DEMO_CAMPAIGNS[(i * 7) % DEMO_CAMPAIGNS.length].name;
    let decision: AeDecision = "accepted";
    let reason = "";
    let notes = ACCEPT_NOTES[i % ACCEPT_NOTES.length];
    if (future) {
      decision = i < 4 ? "pending" : "accepted";
      notes = decision === "pending" ? "" : notes;
    } else if (i % 4 === 1 && rejected < REJECT_PLAN.length) {
      decision = "rejected";
      reason = REJECT_PLAN[rejected].reason;
      notes = REJECT_PLAN[rejected].note;
      rejected++;
    }
    rows.push({
      key: `demo-${i}`, projectId: "", detailId: `demo-${i}`, real: false,
      at: slot(dayOffset, i), prospect, company, email: emailFor(prospect, company), title,
      sdr, campaign, ae, aeEmail: "", decision, held: !future, noShow: false, notes, reason, noteLog: [],
    });
  }
  return rows;
}

export function demoInteractions(m: HeadMeeting): Interaction[] {
  const first = m.prospect.split(" ")[0];
  return [
    { kind: "meeting", at: m.at, title: `Meeting booked with ${m.ae || "an AE"}`, body: m.notes || "Awaiting AE confirmation.", by: m.sdr },
    { kind: "email", at: m.at - 2 * DAY, title: "Re: Quick question about your outbound", body: `Thanks ${m.sdr.split(" ")[0]}, happy to take a call later this week.`, by: first },
    { kind: "call", at: m.at - 3 * DAY, title: "Outbound call · 6 min", body: "Connected. Interested in a walkthrough; asked for a calendar invite.", by: m.sdr },
    { kind: "linkedin", at: m.at - 5 * DAY, title: "LinkedIn message", body: `Hi ${first}, saw ${m.company} is scaling — worth comparing notes?`, by: m.sdr },
    { kind: "email", at: m.at - 8 * DAY, title: `Idea for ${m.company}`, body: `Hi ${first}, reaching out because teams like ${m.company} usually…`, by: m.sdr },
  ];
}

export function statusOf(m: HeadMeeting, now = Date.now()): MeetingStatusLabel {
  if (m.decision === "rejected") return "Rejected";
  if (m.noShow) return "No-show";
  if (m.at > now) return m.decision === "pending" ? "Scheduled" : "Accepted";
  if (m.held) return m.decision === "accepted" && m.notes && /demo|intro|deep|pricing|next/i.test(m.notes) ? "Accepted" : "Held";
  return m.decision === "pending" ? "Scheduled" : "Accepted";
}

export const LOST = new Set(["notInterested", "dealLost"]);
export const HELD = new Set(["done", "opportunity", "signupInitiated", "signupCompleted", "demoLinkShared", "firstTransactionDone", "postMeetingFollowups", "meetingNurture", "contractSent", "dealWon"]);

function parseWhen(date: string, time: string): number {
  const d = String(date || "").trim();
  if (!d) return 0;
  const t = String(time || "").trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T${/^\d{1,2}:\d{2}/.test(t) ? t.padStart(5, "0").slice(0, 5) : "10:00"}:00` : `${d} ${t}`;
  const ms = new Date(iso).getTime();
  if (Number.isFinite(ms)) return ms;
  const fallback = new Date(d).getTime();
  return Number.isFinite(fallback) ? fallback : 0;
}

export function fromDetail(projectId: string, sdrName: string, d: Record<string, unknown>, aeNames: Map<string, string>): HeadMeeting | null {
  const status = String(d.meetingStatus || "");
  if (status === "pipeline") return null;
  const aeEmail = String(d.assignedAe || "").toLowerCase();
  const decision: AeDecision = LOST.has(status) ? "rejected" : aeEmail ? "accepted" : "pending";
  const notesArr = Array.isArray(d.notes) ? (d.notes as Array<{ byName?: string; by?: string; text?: string; at?: string }>) : [];
  const remarks = String(d.remarks || d.meetingSummary || d.additionalInfo || "").trim();
  return {
    key: `${projectId}:${String(d.id)}`,
    projectId,
    detailId: String(d.id),
    real: true,
    at: parseWhen(String(d.meetingDate || ""), String(d.meetingTime || "")),
    prospect: String(d.contactName || d.companyName || "—"),
    company: String(d.companyName || ""),
    email: String(d.contactEmail || "").toLowerCase(),
    title: String(d.contactTitle || ""),
    sdr: String(d.salesRep || sdrName || "—"),
    campaign: String((d as { campaign?: string }).campaign || (d as { campaignName?: string }).campaignName || ""),
    ae: String(d.assignedAeName || aeNames.get(aeEmail) || ""),
    aeEmail,
    decision,
    held: HELD.has(status),
    noShow: status === "noShow",
    notes: remarks || (notesArr.length ? String(notesArr[notesArr.length - 1].text || "") : ""),
    reason: LOST.has(status) ? String((d as { rejectionReason?: string }).rejectionReason || remarks || "") : "",
    noteLog: notesArr.map((n) => ({ by: String(n.byName || n.by || ""), text: String(n.text || ""), at: n.at ? new Date(n.at).getTime() : 0 })),
    cancelled: String(d.sdrState || "") === "cancelled",
  };
}
