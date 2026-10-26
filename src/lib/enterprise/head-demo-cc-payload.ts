import { clockLabel, daysOf, formatInrCompact, type AttentionItem, type CommandCenterPayload, type DateRange, type FunnelStage, type Kpi, type RangePreset, type ScheduleItem } from "@/lib/enterprise/command-center";
import { DEMO_SDRS } from "@/lib/enterprise/head-demo";

function wave(n: number, base: number, swing: number, seed: number): number[] {
  return Array.from({ length: n }, (_, i) => Math.max(0, Math.round(base + swing * Math.sin((i + seed) * 0.9) + ((i * 7 + seed * 3) % 5) - 2)));
}

export function demoCommandCenter(input: {
  company: string;
  person: CommandCenterPayload["person"];
  range: CommandCenterPayload["range"];
  preset: RangePreset;
  today: string;
}): CommandCenterPayload {
  const days = Math.max(1, daysOf(input.range as DateRange).length);
  const scale = days / 30;
  const points = Math.min(days, 14);
  const n = (v: number) => Math.max(1, Math.round(v * scale));

  const accounts = n(1840);
  const leads = n(4260);
  const contacted = n(3120);
  const replied = n(286);
  const booked = n(96);
  const held = n(78);
  const qualified = n(61);
  const target = n(88);
  const attain = Math.round((held / target) * 100);
  const pipeline = n(4_850_000);

  const kpis: Kpi[] = [
    { key: "sdrs", label: "Total SDRs", display: String(DEMO_SDRS.length), sub: "4 territories", delta: { value: 2, dir: "up", unit: "count" }, hint: "Active SDR workspaces in this company", href: "/members", spark: [] },
    { key: "attainment", label: "Goal Attainment", display: `${attain}%`, sub: `${held} of ${target} target`, delta: { value: 6, dir: "up", unit: "points" }, hint: "Meetings held against the monthly target, scaled to the days in this range", href: "/reports", spark: wave(points, 82, 9, 1) },
    { key: "booked", label: "Meetings Booked", display: String(booked), sub: `${(booked / DEMO_SDRS.length).toFixed(1)} per SDR`, delta: { value: n(14), dir: "up", unit: "count" }, hint: "Meetings dated inside this range, pipeline rows excluded", href: "/command-center/meetings-booked", spark: wave(points, 6, 3, 2) },
    { key: "held", label: "Meetings Held", display: String(held), sub: `${Math.round((held / booked) * 100)}% show rate`, delta: { value: n(9), dir: "up", unit: "count" }, hint: "Meetings that actually happened", href: "/master-meetings", spark: wave(points, 5, 2, 3) },
    { key: "qualified", label: "AE Qualified", display: `${Math.round((qualified / held) * 100)}%`, sub: `${qualified} of ${held} held`, delta: { value: 4, dir: "up", unit: "points" }, hint: "Held meetings an AE took on, or that moved to an opportunity or beyond", href: "/master-meetings", spark: [] },
    { key: "pipeline", label: "Pipeline Created", display: formatInrCompact(pipeline), sub: "deal value added", delta: { value: 18, dir: "up", unit: "percent" }, hint: "Sum of deal values on meetings in this range, lost ones excluded", href: "/reports", spark: wave(points, 9, 4, 4) },
  ];

  const stage = (key: string, label: string, value: number, above: number | null, change: number): FunnelStage => ({
    key, label, value,
    conversion: above ? Math.round((value / above) * 1000) / 10 : null,
    delta: { value: Math.abs(change), dir: change >= 0 ? "up" : "down", unit: "count" },
  });
  const funnel: FunnelStage[] = [
    stage("accounts", "Accounts Added", accounts, null, n(210)),
    stage("leads", "Leads Added", leads, null, n(380)),
    stage("contacted", "Contacted", contacted, null, n(260)),
    stage("replied", "Replied", replied, contacted, n(31)),
    stage("booked", "Meetings Booked", booked, replied, n(14)),
    stage("held", "Meetings Held", held, booked, n(9)),
    stage("qualified", "Qualified by AE", qualified, held, n(7)),
  ];

  const behind = DEMO_SDRS.filter((s) => s.health !== "Healthy");
  const attention: AttentionItem[] = [
    { id: "quality-marcus", tone: "rose", icon: "person", title: "Marcus Hale — meeting quality declining", detail: "Show rate fell from 82% to 61% on 8 meetings booked.", meta: "EMEA", action: { label: "Review Meetings", href: "/master-meetings" }, severity: 110 },
    { id: "behind-target", tone: "amber", icon: "workload", title: `${behind.length} SDRs behind on targets`, detail: "Against the target for the days elapsed in this range.", facts: behind.map((s) => `${s.name} — ${s.goalPct}% of pace`), action: { label: "View Workload", href: "/members" }, severity: 80 },
    { id: "campaign-security", tone: "rose", icon: "campaign", title: "Security Infra — Q4 CISO outreach", detail: "Underperforming · reply rate 1.4% vs 4.2% last period · Varun Thakkar", action: { label: "Open Campaign", href: "/campaigns" }, severity: 75 },
    { id: "ae-backlog", tone: "blue", icon: "calendar", title: "6 held meetings awaiting AE feedback", detail: "Oldest is 4 days old — Karan Mehta has 4 of them.", action: { label: "Review Meetings", href: "/master-meetings" }, severity: 60 },
    { id: "accounts-uncovered", tone: "emerald", icon: "accounts", title: "42 high-intent accounts not yet contacted", detail: "Funding and hiring signals in the last 14 days, no outreach started.", action: { label: "Open Target List", href: "/active-tal" }, severity: 50 },
  ];

  const slots: Array<[number, string, string, ScheduleItem["kind"]]> = [
    [9 * 60 + 30, "Zeta Suite — discovery call", "Rahul Menon, VP Engineering · Priya Kapoor", "meeting"],
    [11 * 60, "Weekly pipeline review", "SDR team · 30 min", "event"],
    [12 * 60 + 30, "Razorpay — evaluation", "Neha Iyer, Head of Payments · Sneha Kulkarni", "meeting"],
    [14 * 60, "Freshworks — follow-up", "Arjun Rao, Director IT · Ananya Sharma", "followup"],
    [15 * 60 + 30, "Swiggy — discovery call", "Kavya Nair, Sr. Manager Growth · Neha Patel", "meeting"],
    [17 * 60, "1:1 with Marcus Hale", "Coaching · meeting quality", "event"],
  ];
  const schedule: ScheduleItem[] = slots.map(([mins, title, sub, kind], i) => ({
    id: `demo-${i}`, time: clockLabel(mins), sortKey: String(mins).padStart(4, "0"), title, sub, kind,
    href: kind === "event" ? "#" : "/master-meetings",
  }));

  return {
    ok: true,
    company: input.company,
    person: input.person,
    range: input.range,
    kpis,
    attention,
    funnel,
    insight: { headline: "Meetings held up 13% on last period", detail: "Sneha Kulkarni and Priya Kapoor drove most of the gain, both above 115% of target.", dir: "up" },
    schedule,
    scheduleNote: "Your calendar and today's team meetings",
    signals: {
      highIntent: 42,
      rows: [
        { key: "funding", label: "funding signals", count: 18 },
        { key: "hiring", label: "hiring signals", count: 27 },
        { key: "expansion", label: "expansion signals", count: 11 },
      ],
      window: 14,
    },
    generatedAt: new Date().toISOString(),
  };
}
