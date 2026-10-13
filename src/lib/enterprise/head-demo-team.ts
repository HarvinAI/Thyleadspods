import { DEMO_SDRS, type DemoSdr } from "@/lib/enterprise/head-demo";

export const TEAM_WEEKS = ["Jul 20", "Jul 27", "Aug 3", "Aug 10", "Aug 17", "Aug 24", "Aug 31", "Sep 7"];

export const TEAM_TREND = {
  goal: [58, 61, 66, 69, 66, 72, 71, 78],
  meetings: [32, 35, 36, 38, 36, 40, 42, 44],
  accepted: [24, 25, 25, 25, 28, 32, 34, 36],
  pipeline: [15, 17, 18, 18, 19, 22, 24, 25],
};

export const TEAM_INSIGHTS = [
  { kind: "down", title: "Team goal attainment has dropped 6%", body: "Main drivers: lower meeting conversion and AE acceptance." },
  { kind: "up", title: "Priya’s messaging is outperforming the team", body: "+32% connection rate. Consider sharing as a template." },
  { kind: "idea", title: "Qualification is the top skill gap", body: "Cited in 31% of rejected meetings across 5 SDRs." },
  { kind: "team", title: "Cloud Enterprise campaign is driving highest quality meetings", body: "2.3x more AE-accepted meetings than average." },
] as const;

export const COACHING_PRIORITIES = [
  { label: "Qualification", sdrs: 5, color: "#F87171", tone: "red" },
  { label: "Discovery", sdrs: 3, color: "#FB923C", tone: "orange" },
  { label: "Objection Handling", sdrs: 2, color: "#FBBF24", tone: "amber" },
  { label: "Follow-up Cadence", sdrs: 2, color: "#A78BFA", tone: "purple" },
] as const;

export const TEAM_KPI = {
  sdrsDelta: 2,
  goalPct: 78,
  goalDelta: -6,
  pipelineCr: 2.4,
  pipelineDelta: 18,
};

export type SdrProfile = {
  phone: string;
  role: string;
  kpis: { goal: number; goalDelta: number; activity: number; activityVsTeam: number; connect: number; connectDelta: number; meetings: number; meetingsDelta: number; accepted: number; acceptedVsTeam: number; pipelineL: number; pipelineDelta: number };
  trend: { goal: number[]; activity: number[]; meetings: number[]; accepted: number[] };
  vsTeam: Array<{ label: string; me: number; team: number; unit: string }>;
  takeaways: string[];
  actions: string[];
  activity: Array<{ key: "email" | "call" | "linkedin" | "meeting"; label: string; value: number; delta: number }>;
  meetings: Array<{ date: string; account: string; outcome: "Rejected" | "Held" | "Accepted" | "Scheduled"; feedback: string; ae: string; campaign: string }>;
  skills: Array<{ label: string; pct: number; color: string }>;
  notes: Array<{ by: string; at: string; text: string }>;
  alert: { title: string; body: string } | null;
};

const MARCUS: SdrProfile = {
  phone: "+91 98765 43210",
  role: "SDR",
  kpis: { goal: 67, goalDelta: -14, activity: 72, activityVsTeam: -28, connect: 29, connectDelta: 6, meetings: 8, meetingsDelta: -33, accepted: 50, acceptedVsTeam: -42, pipelineL: 11, pipelineDelta: -38 },
  trend: {
    goal: [80, 74, 75, 70, 71, 72, 69, 71],
    activity: [65, 54, 56, 52, 52, 52, 52, 51],
    meetings: [47, 37, 40, 35, 31, 33, 35, 33],
    accepted: [30, 27, 30, 23, 22, 27, 29, 27],
  },
  vsTeam: [
    { label: "Activity", me: 72, team: 96, unit: "%" },
    { label: "Connection", me: 29, team: 27, unit: "%" },
    { label: "Meetings", me: 8, team: 11, unit: "" },
    { label: "AE Acceptance", me: 50, team: 78, unit: "%" },
  ],
  takeaways: [
    "Activity volume is 28% below team average.",
    "Connection rate is healthy, but meeting conversion is lower (8%).",
    "AE acceptance has dropped by 42%.",
    "Most rejections cite insufficient business pain.",
    "Focus on qualification and discovery to improve meeting quality.",
  ],
  actions: [
    "Review 3 recent calls with rejected meetings",
    "Run a qualification role-play",
    "Pair with top performer (Priya Kapoor) for shadowing",
    "Reevaluate account list and lead mix",
  ],
  activity: [
    { key: "email", label: "Emails Sent", value: 128, delta: -22 },
    { key: "call", label: "Calls Made", value: 86, delta: -18 },
    { key: "linkedin", label: "LinkedIn Touches", value: 34, delta: 12 },
    { key: "meeting", label: "Meetings Booked", value: 8, delta: -33 },
  ],
  meetings: [
    { date: "Sep 12", account: "CloudCo", outcome: "Rejected", feedback: "Not enough business pain", ae: "Aakash Singh", campaign: "Cloud Enterprise" },
    { date: "Sep 10", account: "Nimbus Inc", outcome: "Rejected", feedback: "Wrong persona", ae: "Neha Verma", campaign: "Security Infra" },
    { date: "Sep 8", account: "Acme Corp", outcome: "Held", feedback: "", ae: "Aakash Singh", campaign: "Cloud Enterprise" },
    { date: "Sep 5", account: "Thyleads", outcome: "Rejected", feedback: "No buying intent", ae: "Karan Mehta", campaign: "SMB Growth" },
    { date: "Sep 3", account: "InnovateTech", outcome: "Held", feedback: "", ae: "Riya Malhotra", campaign: "Platform Expansion" },
  ],
  skills: [
    { label: "Qualification", pct: 32, color: "#EF4444" },
    { label: "Discovery", pct: 24, color: "#F59E0B" },
    { label: "Objection Handling", pct: 18, color: "#FBBF24" },
    { label: "Follow-up", pct: 14, color: "#A78BFA" },
    { label: "Opening", pct: 8, color: "#CBD5E1" },
  ],
  notes: [
    { by: "Deepa Krishnan", at: "Sep 10, 2026", text: "Discussed recent rejections. Focus on improving discovery questions." },
    { by: "Deepa Krishnan", at: "Aug 28, 2026", text: "Good improvement in connection rate. Keep testing new messaging." },
  ],
  alert: { title: "At risk of missing monthly target.", body: "Activity is 28% below team average and AE acceptance has dropped." },
};

function scale(base: number[], factor: number): number[] {
  return base.map((v) => Math.max(0, Math.min(100, Math.round(v * factor))));
}

export function profileFor(sdr: DemoSdr, team: { activity: number; connect: number; meetings: number; accepted: number }): SdrProfile {
  if (sdr.name === "Marcus Hale") return MARCUS;
  const f = sdr.goalPct / 67;
  const firstName = sdr.name.split(" ")[0];
  const healthy = sdr.health === "Healthy";
  return {
    ...MARCUS,
    kpis: {
      goal: sdr.goalPct, goalDelta: sdr.lastWeekDelta,
      activity: sdr.activityPct, activityVsTeam: sdr.activityPct - team.activity,
      connect: sdr.connectPct, connectDelta: Math.round(sdr.connectPct / 5),
      meetings: sdr.meetings, meetingsDelta: sdr.lastWeekDelta,
      accepted: sdr.acceptedPct, acceptedVsTeam: sdr.acceptedPct - team.accepted,
      pipelineL: sdr.pipelineL, pipelineDelta: Math.round(sdr.lastWeekDelta * 1.2),
    },
    trend: {
      goal: scale(MARCUS.trend.goal, Math.min(1.35, f)),
      activity: scale(MARCUS.trend.activity, sdr.activityPct / 72),
      meetings: scale(MARCUS.trend.meetings, sdr.meetings / 8),
      accepted: scale(MARCUS.trend.accepted, sdr.acceptedPct / 50),
    },
    vsTeam: [
      { label: "Activity", me: sdr.activityPct, team: team.activity, unit: "%" },
      { label: "Connection", me: sdr.connectPct, team: team.connect, unit: "%" },
      { label: "Meetings", me: sdr.meetings, team: team.meetings, unit: "" },
      { label: "AE Acceptance", me: sdr.acceptedPct, team: team.accepted, unit: "%" },
    ],
    takeaways: healthy
      ? [
          `${firstName} is pacing at ${sdr.goalPct}% of target.`,
          `Activity is ${sdr.activityPct - team.activity >= 0 ? "above" : "below"} team average (${sdr.activityPct}%).`,
          `AE acceptance is strong at ${sdr.acceptedPct}%.`,
          "Messaging is converting connections into meetings well.",
        ]
      : [
          `Goal attainment is at ${sdr.goalPct}% — below the team.`,
          `Activity is ${Math.abs(sdr.activityPct - team.activity)}% ${sdr.activityPct >= team.activity ? "above" : "below"} team average.`,
          `AE acceptance is ${sdr.acceptedPct}% vs team ${team.accepted}%.`,
          "Most rejections cite insufficient business pain.",
        ],
    actions: healthy
      ? ["Share top-performing sequence with the team", "Record a call for the team library", "Stretch target for next month"]
      : MARCUS.actions,
    alert: sdr.health === "At Risk"
      ? { title: "At risk of missing monthly target.", body: `Goal attainment is ${sdr.goalPct}% and AE acceptance is ${sdr.acceptedPct}%.` }
      : sdr.health === "Watch"
        ? { title: "Trending behind target.", body: `Goal attainment is ${sdr.goalPct}% with ${sdr.meetings} meetings booked.` }
        : null,
    meetings: MARCUS.meetings.map((m, i) => ({ ...m, outcome: healthy && m.outcome === "Rejected" && i % 2 === 0 ? "Accepted" : m.outcome, feedback: healthy && m.outcome === "Rejected" && i % 2 === 0 ? "" : m.feedback })),
    activity: MARCUS.activity.map((a) => ({ ...a, value: a.key === "meeting" ? sdr.meetings : Math.round(a.value * (sdr.activityPct / 72)), delta: a.key === "meeting" ? sdr.lastWeekDelta : Math.round(a.delta * (healthy ? -0.6 : 1)) })),
  };
}

export { DEMO_SDRS };
