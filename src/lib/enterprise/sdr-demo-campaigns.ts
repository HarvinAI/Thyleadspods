export type SdrChannel = "email" | "linkedin";
export type SdrCampaignStatus = "active" | "paused" | "completed" | "draft";

export type SdrCampaignCard = {
  id: string;
  channel: SdrChannel;
  name: string;
  status: SdrCampaignStatus;
  startedAt: string;
  updatedAt: string;
  target: number;
  sent: number;
  s3: number;
  s4: number;
  s5: number;
  opened: number;
  description: string;
  tags: string[];
  owners: string[];
  lastActivityAt: string;
  lastActivityCount: number;
  pausedByYou?: boolean;
  projectId: string;
  clientName: string;
  heyreachId: number | null;
  demo: boolean;
};

export type SdrTrendPoint = { date: string; a: number; b: number; c: number; d: number };
export type SdrTopMessage = { preview: string; campaign: string; campaignId: string; replies: number; rate: number };
export type SdrStepStat = { key: string; label: string; sent: number; opened: number; accepted: number; replied: number; bounced: number };
export type SdrLinkedInFlow = { leads: number; crSent: number; crAccepted: number; msgSent: number; msgReplies: number };

export type SdrCampaignsPayload = {
  channel: SdrChannel;
  campaigns: SdrCampaignCard[];
  projects: Array<{ id: string; name: string }>;
  range: { days: number; sent: number; s2: number; s3: number; s4: number; s5: number; series: SdrTrendPoint[] };
  rangeByCampaign: Record<string, { sent: number; s2: number; s3: number; s4: number; s5: number }>;
  top: SdrTopMessage[];
  steps?: SdrStepStat[];
  flow?: SdrLinkedInFlow;
  warming?: boolean;
  configured?: boolean;
  fetchedAt?: string | null;
};

const day = (offset: number, hour = 10, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};

export const DEMO_EMAIL_CAMPAIGNS: SdrCampaignCard[] = [
  { id: "900001", channel: "email", name: "EMEA Logistics — Q3 Outbound", status: "active", startedAt: "2026-09-01", updatedAt: day(0, 10, 24), target: 1000, sent: 742, s3: 212, s4: 69, s5: 18, opened: 512, description: "Outbound to procurement heads at logistics companies in EMEA.", tags: ["Logistics", "EMEA", "Procurement", "Mid-Market", "Q3"], owners: ["Marcus Hale", "Rahul Mehta", "Priya Kapoor", "Ananya Sharma"], lastActivityAt: day(0, 10, 24), lastActivityCount: 42, projectId: "", clientName: "", heyreachId: null, demo: true },
  { id: "900005", channel: "email", name: "AI Startups — Founder Outreach", status: "active", startedAt: "2026-08-28", updatedAt: day(1, 16, 12), target: 800, sent: 620, s3: 148, s4: 52, s5: 12, opened: 401, description: "Targeting founders of early-stage AI startups in US & India.", tags: ["AI", "Founders", "US", "India"], owners: ["Sneha Kulkarni", "Mohit Khanna", "Aditya Rao"], lastActivityAt: day(1, 16, 12), lastActivityCount: 28, projectId: "", clientName: "", heyreachId: null, demo: true },
  { id: "900007", channel: "email", name: "Enterprise SaaS — VP Sales", status: "paused", startedAt: "2026-08-10", updatedAt: day(4, 11, 3), target: 600, sent: 420, s3: 64, s4: 18, s5: 6, opened: 260, description: "Executive outreach to mid-market & enterprise SaaS sales leaders.", tags: ["SaaS", "VP Sales", "Enterprise"], owners: ["Neha Patel", "Arjun Prasad"], lastActivityAt: day(4, 11, 3), lastActivityCount: 0, pausedByYou: true, projectId: "", clientName: "", heyreachId: null, demo: true },
  { id: "900003", channel: "email", name: "Security Infra — CISO Outreach", status: "completed", startedAt: "2026-07-01", updatedAt: "2026-07-31T12:00:00Z", target: 600, sent: 600, s3: 166, s4: 31, s5: 9, opened: 380, description: "Four-step sequence anchored on a breach-cost benchmark.", tags: ["Security", "CISO", "Mid-Market"], owners: ["Varun Thakkar", "Rahul Mehta"], lastActivityAt: "2026-07-31T12:00:00Z", lastActivityCount: 0, projectId: "", clientName: "", heyreachId: null, demo: true },
  { id: "900008", channel: "email", name: "Platform Expansion — Existing Logos", status: "completed", startedAt: "2026-06-10", updatedAt: "2026-07-10T12:00:00Z", target: 300, sent: 300, s3: 81, s4: 17, s5: 4, opened: 190, description: "Expansion plays tied to product usage for current customers.", tags: ["Expansion", "Customers"], owners: ["Aditya Rao"], lastActivityAt: "2026-07-10T12:00:00Z", lastActivityCount: 0, projectId: "", clientName: "", heyreachId: null, demo: true },
];

export const DEMO_LINKEDIN_CAMPAIGNS: SdrCampaignCard[] = [
  { id: "li-demo-1", channel: "linkedin", name: "LinkedIn — Procurement Heads (EMEA)", status: "active", startedAt: "2026-08-15", updatedAt: day(0, 10, 24), target: 1200, sent: 742, s3: 212, s4: 69, s5: 18, opened: 0, description: "Outreach to procurement leaders in EMEA region to drive pipeline for Q4.", tags: ["Procurement", "EMEA", "Mid-Market", "Q4", "Manufacturing"], owners: ["Anita Sharma", "James Walker", "Marcus Hale", "Deepa Krishnan"], lastActivityAt: day(0, 10, 24), lastActivityCount: 67, projectId: "", clientName: "", heyreachId: null, demo: true },
  { id: "li-demo-2", channel: "linkedin", name: "LinkedIn — Ops Leaders (DACH)", status: "active", startedAt: "2026-09-01", updatedAt: day(1, 16, 12), target: 800, sent: 320, s3: 119, s4: 36, s5: 9, opened: 0, description: "Targeting operations leaders in DACH region for our expansion initiative.", tags: ["Operations", "DACH", "Enterprise"], owners: ["Anita Sharma", "Mohit Khanna"], lastActivityAt: day(1, 16, 12), lastActivityCount: 42, projectId: "", clientName: "", heyreachId: null, demo: true },
  { id: "li-demo-3", channel: "linkedin", name: "LinkedIn — Growth Leaders (UK)", status: "paused", startedAt: "2026-07-20", updatedAt: day(6, 11, 3), target: 500, sent: 410, s3: 132, s4: 41, s5: 11, opened: 0, description: "Connecting with growth and marketing leaders at UK scale-ups.", tags: ["Growth", "UK", "Scale-up"], owners: ["James Walker"], lastActivityAt: day(6, 11, 3), lastActivityCount: 0, pausedByYou: true, projectId: "", clientName: "", heyreachId: null, demo: true },
  { id: "li-demo-4", channel: "linkedin", name: "LinkedIn — RevOps (D2C)", status: "completed", startedAt: "2026-06-02", updatedAt: "2026-07-14T12:00:00Z", target: 400, sent: 400, s3: 151, s4: 47, s5: 12, opened: 0, description: "RevOps leaders at direct-to-consumer brands.", tags: ["RevOps", "D2C"], owners: ["Deepa Krishnan", "Marcus Hale"], lastActivityAt: "2026-07-14T12:00:00Z", lastActivityCount: 0, projectId: "", clientName: "", heyreachId: null, demo: true },
];

function wave(i: number, base: number, amp: number, seed: number): number {
  const v = base + amp * Math.sin((i + seed) / 2.1) + (amp / 2) * Math.cos((i * 1.7 + seed) / 1.3);
  return Math.max(0, Math.round(v));
}

export function demoSeries(channel: SdrChannel, days: number): SdrTrendPoint[] {
  const out: SdrTrendPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = days - 1 - i;
    const iso = d.toISOString().slice(0, 10);
    out.push(channel === "linkedin"
      ? { date: iso, a: wave(k, 85, 14, 1), b: wave(k, 42, 9, 3), c: wave(k, 20, 4, 5), d: wave(k, 6, 2, 7) }
      : { date: iso, a: wave(k, 95, 16, 2), b: wave(k, 58, 11, 4), c: wave(k, 22, 5, 6), d: wave(k, 3, 1.5, 8) });
  }
  return out;
}

export const DEMO_LINKEDIN_TOP: SdrTopMessage[] = [
  { preview: "Hi {{first_name}}, I came across your profile while looking at procurement teams in EMEA…", campaign: "Procurement Heads (EMEA)", campaignId: "li-demo-1", replies: 28, rate: 12.4 },
  { preview: "Noticed {{company}} is expanding in DACH — curious how your ops team is handling it…", campaign: "Ops Leaders (DACH)", campaignId: "li-demo-2", replies: 21, rate: 10.1 },
  { preview: "Quick question — are you currently rethinking how suppliers are onboarded?", campaign: "Procurement Heads (EMEA)", campaignId: "li-demo-1", replies: 18, rate: 8.7 },
];

export const DEMO_EMAIL_TOP: SdrTopMessage[] = [
  { preview: "Quick question about {{company}}'s Q4 logistics plan", campaign: "EMEA Logistics — Q3 Outbound", campaignId: "900001", replies: 96, rate: 13.1 },
  { preview: "Idea for {{first_name}} — cutting supplier onboarding time", campaign: "AI Startups — Founder Outreach", campaignId: "900005", replies: 64, rate: 10.3 },
  { preview: "Re: following up on my last note", campaign: "EMEA Logistics — Q3 Outbound", campaignId: "900001", replies: 41, rate: 7.6 },
];

export function demoPayload(channel: SdrChannel, days: number): SdrCampaignsPayload {
  const campaigns = channel === "linkedin" ? DEMO_LINKEDIN_CAMPAIGNS : DEMO_EMAIL_CAMPAIGNS;
  const series = demoSeries(channel, days);
  const sum = (k: keyof SdrTrendPoint) => series.reduce((a, p) => a + (p[k] as number), 0);
  const sent = sum("a");
  const rangeByCampaign: SdrCampaignsPayload["rangeByCampaign"] = {};
  const live = campaigns.filter((c) => c.status === "active" || c.status === "paused");
  const liveSent = live.reduce((a, c) => a + c.sent, 0) || 1;
  for (const c of campaigns) {
    const share = live.includes(c) ? c.sent / liveSent : 0;
    rangeByCampaign[c.id] = channel === "linkedin"
      ? { sent: Math.round(sent * share), s2: Math.round(sum("b") * share), s3: Math.round(sum("c") * share), s4: Math.round(sum("d") * share), s5: 0 }
      : { sent: Math.round(sent * share), s2: Math.round(sum("b") * share), s3: Math.round(sum("c") * share), s4: Math.round(c.s4 * share * 1.2), s5: Math.round(c.s5 * share * 1.2) };
  }
  const agg = Object.values(rangeByCampaign);
  return {
    channel,
    campaigns,
    projects: [],
    range: {
      days, sent, series,
      s2: sum("b"), s3: sum("c"),
      s4: channel === "linkedin" ? sum("d") : agg.reduce((a, r) => a + r.s4, 0),
      s5: channel === "linkedin" ? 0 : agg.reduce((a, r) => a + r.s5, 0),
    },
    rangeByCampaign,
    top: channel === "linkedin" ? DEMO_LINKEDIN_TOP : DEMO_EMAIL_TOP,
    steps: demoSteps(channel, sent, sum("b"), sum("c")),
    ...(channel === "linkedin" ? { flow: demoFlow(campaigns) } : {}),
  };
}

function demoFlow(campaigns: SdrCampaignCard[]): SdrLinkedInFlow {
  const total = (k: "target" | "sent" | "s3" | "s4") => campaigns.reduce((a, c) => a + c[k], 0);
  const accepted = total("s3");
  return { leads: total("target"), crSent: total("sent"), crAccepted: accepted, msgSent: Math.round(accepted * 1.62), msgReplies: total("s4") };
}

function demoSteps(channel: SdrChannel, sent: number, b: number, c: number): SdrStepStat[] {
  const row = (key: string, label: string, v: Partial<SdrStepStat>): SdrStepStat => ({ key, label, sent: 0, opened: 0, accepted: 0, replied: 0, bounced: 0, ...v });
  if (channel === "linkedin") {
    const msgReplies = Math.round(c * 0.85);
    return [
      row("connection", "Connection request", { sent, accepted: b }),
      row("message", "Message", { sent: Math.round(b * 0.9), replied: msgReplies }),
      row("inmail", "InMail", { sent: Math.round(sent * 0.06), replied: c - msgReplies }),
    ];
  }
  const share = [0.46, 0.28, 0.17, 0.09];
  const replyShare = [0.52, 0.27, 0.14, 0.07];
  return share.map((s, i) => row(`step-${i + 1}`, `Step ${i + 1}`, {
    sent: Math.round(sent * s), opened: Math.round(b * s), replied: Math.round(c * replyShare[i]), bounced: Math.round(sent * s * 0.012),
  }));
}
