import { dayKey, dayKeyToDate, daysInRange, rangeLabel, shiftDay, todayKey } from "@/lib/day-key";


export type RangePreset =
  | "this-week"
  | "last-week"
  | "last-7"
  | "last-30"
  | "this-month"
  | "last-90"
  | "custom";

export const RANGE_PRESETS: Array<{ key: RangePreset; label: string }> = [
  { key: "this-week", label: "This week" },
  { key: "last-week", label: "Last week" },
  { key: "last-7", label: "Last 7 days" },
  { key: "last-30", label: "Last 30 days" },
  { key: "this-month", label: "This month" },
  { key: "last-90", label: "Last 90 days" },
];

export const DEFAULT_PRESET: RangePreset = "this-week";

export type DateRange = { from: string; to: string };

function mondayOf(key: string): string {
  const d = dayKeyToDate(key);
  const js = d.getDay();
  return shiftDay(key, js === 0 ? -6 : 1 - js);
}

export function resolveRange(preset: RangePreset, now: Date = new Date()): DateRange {
  const today = todayKey(now);
  switch (preset) {
    case "last-week": {
      const monday = shiftDay(mondayOf(today), -7);
      return { from: monday, to: shiftDay(monday, 6) };
    }
    case "last-7":
      return { from: shiftDay(today, -6), to: today };
    case "last-30":
      return { from: shiftDay(today, -29), to: today };
    case "last-90":
      return { from: shiftDay(today, -89), to: today };
    case "this-month": {
      const d = dayKeyToDate(today);
      const first = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
      return { from: first, to: today };
    }
    case "this-week":
    default: {
      const monday = mondayOf(today);
      return { from: monday, to: shiftDay(monday, 6) };
    }
  }
}

export function previousRange({ from, to }: DateRange): DateRange {
  const span = Math.max(1, daysInRange(from, to));
  return { from: shiftDay(from, -span), to: shiftDay(from, -1) };
}

export function comparisonLabel(range: DateRange): string {
  const span = daysInRange(range.from, range.to);
  if (span === 7) return "vs last week";
  if (span === 1) return "vs yesterday";
  if (span >= 28 && span <= 31) return "vs last month";
  return `vs previous ${span} days`;
}

export { rangeLabel, dayKey };

export function sanitizeRange(fromRaw: string, toRaw: string, now: Date = new Date()): DateRange | null {
  const from = dayKey(fromRaw);
  const to = dayKey(toRaw);
  if (!from || !to) return null;
  const ordered = from <= to ? { from, to } : { from: to, to: from };
  if (daysInRange(ordered.from, ordered.to) > 366) {
    return { from: shiftDay(ordered.to, -365), to: ordered.to };
  }
  void now;
  return ordered;
}

export function formatInrCompact(n: number): string {
  const v = Math.round(Number(n) || 0);
  if (v === 0) return "₹0";
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  const trim = (x: number) => String(Number(x.toFixed(1)));
  if (a >= 10_000_000) return `${sign}₹${trim(a / 10_000_000)}Cr`;
  if (a >= 100_000) return `${sign}₹${trim(a / 100_000)}L`;
  if (a >= 1_000) return `${sign}₹${trim(a / 1_000)}K`;
  return `${sign}₹${a}`;
}



export const LOST_STATUSES = new Set(["notInterested", "dealLost", "noShow"]);

export const QUALIFIED_STATUSES = new Set([
  "opportunity", "contractSent", "dealWon", "signupCompleted", "firstTransactionDone", "postMeetingFollowups",
]);

export function pct(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 100);
}

export function daysOf(range: DateRange): string[] {
  const out: string[] = [];
  let cursor = range.from;
  for (let i = 0; i < 400 && cursor <= range.to; i++) {
    out.push(cursor);
    cursor = shiftDay(cursor, 1);
  }
  return out;
}

export function proratedTarget(monthly: number, range: DateRange): number {
  if (!monthly || monthly <= 0) return 0;
  let total = 0;
  let cursor = range.from;
  while (cursor <= range.to) {
    const d = dayKeyToDate(cursor);
    const year = d.getFullYear();
    const month = d.getMonth();
    const lastOfMonth = new Date(year, month + 1, 0).getDate();
    const monthEndKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(lastOfMonth).padStart(2, "0")}`;
    const sliceEnd = monthEndKey < range.to ? monthEndKey : range.to;
    total += (monthly * daysInRange(cursor, sliceEnd)) / lastOfMonth;
    cursor = shiftDay(sliceEnd, 1);
  }
  return total;
}

export function minutesOfDay(raw: string | undefined): number {
  const s = String(raw || "").trim().toUpperCase();
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/);
  if (!m) return 24 * 60;
  let h = Number(m[1]) || 0;
  const mins = Number(m[2] || 0);
  if (m[3] === "PM" && h < 12) h += 12;
  if (m[3] === "AM" && h === 12) h = 0;
  return h * 60 + mins;
}

export function clockLabel(mins: number): string {
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} ${ampm}`;
}


export type Delta = {
  value: number;
  dir: "up" | "down" | "flat";
  unit: "count" | "percent" | "points";
  inverse?: boolean;
} | null;

export type Kpi = {
  key: string;
  label: string;
  display: string;
  sub: string;
  delta: Delta;
  hint: string;
  href: string;
  spark: number[];
};

export type AttentionTone = "rose" | "amber" | "blue" | "emerald";

export type AttentionItem = {
  id: string;
  tone: AttentionTone;
  icon: "person" | "campaign" | "calendar" | "workload" | "accounts";
  title: string;
  detail: string;
  meta?: string;
  facts?: string[];
  action: { label: string; href: string };
  severity: number;
};

export type FunnelStage = {
  key: string;
  label: string;
  value: number;
  conversion: number | null;
  delta: Delta;
};

export type ScheduleItem = {
  id: string;
  time: string;
  sortKey: string;
  title: string;
  sub: string;
  kind: "meeting" | "event" | "followup";
  href: string;
};

export type SignalRow = { key: string; label: string; count: number };

export type CampaignHealth = {
  id: string;
  name: string;
  owner: string;
  status: "critical" | "warning" | "healthy";
  sent: number;
  replied: number;
  replyRate: number;
  prevReplyRate: number | null;
  lifetimeSent: number;
  lifetimeReplyRate: number;
  windowed: boolean;
  bounceRate: number;
  openRate: number;
  positive: number;
  reasons: string[];
  href: string;
};

export type AeFeedback = {
  rejected: number;
  held: number;
  rate: number;
  selfDisqualified: number;
  noShows: number;
  topReason: string;
  items: Array<{ id: string; company: string; sdr: string; ae: string; reason: string; date: string; href: string }>;
};

export type CommandCenterPayload = {
  ok: true;
  company: string;
  person: { name: string; firstName: string; email: string; avatarUrl: string };
  range: DateRange & { label: string; preset: RangePreset; comparison: string; prev: DateRange };
  kpis: Kpi[];
  attention: AttentionItem[];
  funnel: FunnelStage[];
  insight: { headline: string; detail: string; dir: "up" | "down" } | null;
  schedule: ScheduleItem[];
  scheduleNote: string;
  signals: { highIntent: number; rows: SignalRow[]; window: number };
  generatedAt: string;
};


export type MeetingsBookedPayload = {
  ok: true;
  company: string;
  range: DateRange & { label: string; preset: RangePreset; comparison: string; prev: DateRange };
  kpis: Kpi[];
  trend: Array<{ label: string; booked: number; target: number; conversion: number | null }>;
  insights: Array<{ tone: "up" | "down" | "idea"; title: string; detail: string }>;
  bySdr: Array<{
    id: string; name: string; initials: string; region: string;
    target: number; booked: number; toTarget: number; vsPrev: number; href: string;
  }>;
  byCampaign: Array<{ name: string; booked: number; share: number }>;
  bySource: Array<{ key: string; label: string; count: number; share: number }>;
  topAccounts: Array<{ company: string; campaign: string; booked: number; status: string; statusKey: string }>;
  quality: Array<{ key: string; label: string; value: number; share: number }>;
  reasons: Array<{ label: string; count: number; share: number }>;
  lostTotal: number;
  generatedAt: string;
};

export function greetingFor(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export const HEADER_QUOTES: string[] = [
  "A high-performing SDR team isn't built on more tools, but on better decisions.",
  "The pipeline you inspect is the pipeline you get.",
  "Activity is easy to count. Progress is what needs looking at.",
  "Every meeting held is a week of prospecting that worked.",
  "Coach the calls, and the numbers coach themselves.",
  "A booked meeting is a promise; a held meeting is a result.",
  "Targets don't slip in a month. They slip in a week nobody looked at.",
];

export function quoteForDay(now: Date = new Date()): string {
  const key = todayKey(now);
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 9973;
  return HEADER_QUOTES[h % HEADER_QUOTES.length];
}

export function proratedTargetByMonth(monthly: (monthKey: string) => number, range: DateRange): number {
  let total = 0;
  let cursor = range.from;
  while (cursor <= range.to) {
    const d = dayKeyToDate(cursor);
    const year = d.getFullYear();
    const month = d.getMonth();
    const lastOfMonth = new Date(year, month + 1, 0).getDate();
    const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
    const monthEndKey = `${monthKey}-${String(lastOfMonth).padStart(2, "0")}`;
    const sliceEnd = monthEndKey < range.to ? monthEndKey : range.to;
    const value = Number(monthly(monthKey)) || 0;
    if (value > 0) total += (value * daysInRange(cursor, sliceEnd)) / lastOfMonth;
    cursor = shiftDay(sliceEnd, 1);
  }
  return total;
}
