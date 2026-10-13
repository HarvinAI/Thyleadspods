export type PerfKpiKey = "emails" | "calls" | "linkedin" | "replies" | "meetings" | "pipeline";

export type PerfKpi = { key: PerfKpiKey; value: number; prev: number; target: number; live: boolean };

export type PerfInsight = { kind: "reply" | "time" | "persona" | "target" | "calls" | "linkedin"; title: string; body: string; href: string };

export type PerfPayload = {
  range: { from: string; to: string };
  live: { trend: boolean; heatmap: boolean; persona: boolean; channel: boolean; campaigns: boolean; templates: boolean };
  kpis: PerfKpi[];
  trend: { days: string[]; emails: number[]; calls: number[]; linkedin: number[]; replies: number[]; meetings: number[] };
  heatmap: { personas: string[]; rate: number[][]; count: number[][]; window: string[][] };
  persona: { replies: Array<{ persona: string; value: number }>; meetings: Array<{ persona: string; value: number }> };
  channel: { email: number; linkedin: number; calls: number; others: number };
  campaigns: Array<{ id: string; name: string; sent: number; replyPct: number; meetings: number; pipeline: number; href: string }>;
  templates: Array<{ id: string; name: string; replyPct: number; used: number; href: string }>;
  insights: PerfInsight[];
};

export const PERSONAS = ["Head of Growth", "Founder / CEO", "VP Sales", "Procurement Head", "CTO", "Marketing Head", "Operations Head", "Others"];

export const MONTHLY_TARGETS: Record<PerfKpiKey, number> = {
  emails: 500, calls: 300, linkedin: 150, replies: 70, meetings: 20, pipeline: 2_000_000,
};

export const DEMO_KPIS: Record<PerfKpiKey, { value: number; prev: number }> = {
  emails: { value: 612, prev: 519 },
  calls: { value: 298, prev: 281 },
  linkedin: { value: 154, prev: 128 },
  replies: { value: 96, prev: 75 },
  meetings: { value: 25, prev: 19 },
  pipeline: { value: 2_800_000, prev: 2_260_000 },
};

const SHAPE = [0.55, 0.62, 0.5, 0.7, 0.58, 0.66, 0.6, 0.74, 0.63, 0.69, 0.72, 0.65, 0.76, 0.7, 0.68, 0.73, 0.79, 0.71, 0.77, 0.74, 0.8, 0.76, 0.83, 0.78, 0.81, 0.86, 0.79, 0.88, 0.84, 0.9, 0.95];

export function demoTrend(days: string[]): PerfPayload["trend"] {
  const n = days.length;
  const at = (i: number) => SHAPE[Math.round((i / Math.max(1, n - 1)) * (SHAPE.length - 1))];
  const wobble = (i: number, seed: number) => ((Math.sin(i * 1.7 + seed) + 1) / 2) * 0.18 - 0.09;
  return {
    days,
    emails: days.map((_, i) => Math.round(200 * (at(i) + wobble(i, 1)))),
    calls: days.map((_, i) => Math.round(160 * (at(i) + wobble(i, 2)) - 10)),
    linkedin: days.map((_, i) => Math.round(110 * (at(i) + wobble(i, 3)) - 10)),
    replies: days.map((_, i) => Math.round(70 * (at(i) + wobble(i, 4)) - 8)),
    meetings: days.map((_, i) => Math.round(55 * (at(i) + wobble(i, 5)) - 10)),
  };
}

export const DEMO_HEAT_RATE: number[][] = [
  [8, 26, 24, 14, 6, 4, 7],
  [12, 27, 38, 18, 6, 3, 14],
  [5, 24, 22, 12, 6, 3, 5],
  [6, 9, 26, 10, 5, 3, 6],
  [4, 9, 16, 15, 5, 3, 4],
  [5, 11, 12, 13, 6, 3, 6],
  [7, 15, 5, 14, 6, 3, 5],
  [9, 10, 4, 4, 5, 12, 8],
];

const WINDOWS = ["9 AM – 11 AM", "10 AM – 12 PM", "11 AM – 1 PM", "2 PM – 4 PM", "3 PM – 5 PM", "4 PM – 6 PM"];

export const DEMO_HEATMAP: PerfPayload["heatmap"] = {
  personas: PERSONAS,
  rate: DEMO_HEAT_RATE,
  count: DEMO_HEAT_RATE.map((row) => row.map((v) => Math.round(v * 1.1))),
  window: DEMO_HEAT_RATE.map((row, r) => row.map((_, c) => WINDOWS[(r + c * 2) % WINDOWS.length])),
};

export const DEMO_PERSONA: PerfPayload["persona"] = {
  replies: [
    { persona: "Head of Growth", value: 34 }, { persona: "Founder / CEO", value: 27 }, { persona: "VP Sales", value: 14 },
    { persona: "Procurement Head", value: 10 }, { persona: "CTO", value: 7 }, { persona: "Marketing Head", value: 4 },
    { persona: "Operations Head", value: 3 }, { persona: "Others", value: 7 },
  ],
  meetings: [
    { persona: "Head of Growth", value: 8 }, { persona: "Founder / CEO", value: 7 }, { persona: "VP Sales", value: 4 },
    { persona: "Procurement Head", value: 2 }, { persona: "CTO", value: 2 }, { persona: "Marketing Head", value: 1 },
    { persona: "Operations Head", value: 0 }, { persona: "Others", value: 1 },
  ],
};

export const DEMO_CHANNEL: PerfPayload["channel"] = { email: 52, linkedin: 24, calls: 12, others: 8 };

export const DEMO_CAMPAIGNS: PerfPayload["campaigns"] = [
  { id: "d1", name: "Q3 Outbound (Fintech)", sent: 220, replyPct: 18, meetings: 9, pipeline: 1_200_000, href: "/campaigns" },
  { id: "d2", name: "SaaS Ops Leaders", sent: 180, replyPct: 12, meetings: 6, pipeline: 800_000, href: "/campaigns" },
  { id: "d3", name: "E-commerce Expansion", sent: 120, replyPct: 8, meetings: 4, pipeline: 400_000, href: "/campaigns" },
  { id: "d4", name: "LinkedIn – Procurement", sent: 92, replyPct: 10, meetings: 3, pipeline: 300_000, href: "/campaigns?ch=linkedin" },
  { id: "d5", name: "Re-engagement (Inactive)", sent: 68, replyPct: 6, meetings: 2, pipeline: 100_000, href: "/campaigns" },
];

export const DEMO_TEMPLATES: PerfPayload["templates"] = [
  { id: "t1", name: "Quick intro – Fintech", replyPct: 42, used: 128, href: "/templates" },
  { id: "t2", name: "Value prop – SaaS Ops", replyPct: 36, used: 104, href: "/templates" },
  { id: "t3", name: "Event follow-up", replyPct: 28, used: 97, href: "/templates" },
  { id: "t4", name: "Case study share", replyPct: 24, used: 76, href: "/templates" },
  { id: "t5", name: "Re-engagement (short)", replyPct: 21, used: 69, href: "/templates" },
];

export const DEMO_INSIGHTS: PerfInsight[] = [
  { kind: "reply", title: "Strong reply rate this week", body: "Your reply rate is 28% higher than last month, driven by personalized intros in your Fintech campaign.", href: "/campaigns" },
  { kind: "time", title: "Best time to reach out", body: "You get 2.4x more replies on Tuesdays between 10 AM – 12 PM.", href: "/tasks" },
  { kind: "persona", title: "Top performing persona", body: "Heads of Growth have the highest reply rate (36%). Consider focusing more outreach here.", href: "/leads" },
  { kind: "target", title: "You're on track!", body: "You're 25% ahead of your meetings target. Keep the momentum going!", href: "/meetings" },
  { kind: "calls", title: "Calls are converting", body: "1 in 4 connected calls turned into a meeting this month — above the team average.", href: "/dialer" },
  { kind: "linkedin", title: "LinkedIn is warming up", body: "LinkedIn touches are up 20%. Pair them with a call within 24 hours for best results.", href: "/campaigns?ch=linkedin" },
];
