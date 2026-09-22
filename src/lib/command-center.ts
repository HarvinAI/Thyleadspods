import { dayKey, dayKeyToDate, daysInRange, rangeLabel, shiftDay, todayKey } from "@/lib/day-key";

/**
 * What the head of sales is shown when they sign in, and the shape of the answer.
 *
 * The date range is the whole page's unit: every number, every delta and every alert is
 * "in this window, against the window before it". So the range maths lives here, where
 * both the route that computes the numbers and the screen that renders them read the same
 * definition — a page where the header says "this week" and a card quietly means "this
 * month" is worse than no card.
 *
 * Nothing in this module may import mongoose: the browser imports it too.
 */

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

/** Monday of the week a day falls in — weeks run Mon–Sun, as the targets do. */
function mondayOf(key: string): string {
  const d = dayKeyToDate(key);
  const js = d.getDay(); // 0=Sun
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

/**
 * The window immediately before this one, of the same length.
 *
 * Every "vs last week" on the page is measured against this, so a head who switches the
 * range to 30 days gets a comparison against the previous 30 days rather than a week that
 * no longer means anything.
 */
export function previousRange({ from, to }: DateRange): DateRange {
  const span = Math.max(1, daysInRange(from, to));
  return { from: shiftDay(from, -span), to: shiftDay(from, -1) };
}

/** "vs last week" / "vs previous 30 days" — what the delta is actually compared against. */
export function comparisonLabel(range: DateRange): string {
  const span = daysInRange(range.from, range.to);
  if (span === 7) return "vs last week";
  if (span === 1) return "vs yesterday";
  if (span >= 28 && span <= 31) return "vs last month";
  return `vs previous ${span} days`;
}

export { rangeLabel, dayKey };

/** Clamp a hand-typed range: valid days, in order, and never longer than a year. */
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

/**
 * Money the way an Indian sales floor says it: ₹2.4Cr, ₹12.5L, ₹45K.
 *
 * Deal values here run to eight figures, and a card that reads "₹24,00,00,000" is a
 * number nobody can take in at a glance — which is the entire job of a headline stat.
 */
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


// --- Shared counting rules ----------------------------------------------------------
//
// The Command Center and the Meetings Booked breakdown answer the same questions at
// different depths, and the moment each owned its own copy of "what counts as held" the
// headline and the page it links to would start disagreeing. One definition, imported by
// both.

/** A meeting that fell over. Counted separately because a rise here is bad news. */
export const LOST_STATUSES = new Set(["notInterested", "dealLost", "noShow"]);

/**
 * A meeting that survived the AE.
 *
 * Two ways to earn it. The explicit one is a status past the meeting itself — an
 * opportunity, a contract, a won deal, a completed signup. The implicit one is a meeting
 * that happened and is sitting with a named AE: the SDR handed it over and the AE kept it.
 * Teams that do not use the later statuses still get a number that means something.
 */
export const QUALIFIED_STATUSES = new Set([
  "opportunity", "contractSent", "dealWon", "signupCompleted", "firstTransactionDone", "postMeetingFollowups",
]);

export function pct(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 100);
}

/** Every day in the range, in order — the x-axis every trend is drawn against. */
export function daysOf(range: DateRange): string[] {
  const out: string[] = [];
  let cursor = range.from;
  // Guarded rather than while(true): a malformed range must not spin the request.
  for (let i = 0; i < 400 && cursor <= range.to; i++) {
    out.push(cursor);
    cursor = shiftDay(cursor, 1);
  }
  return out;
}

/**
 * A month's target, scaled to the days the range actually covers.
 *
 * Targets are set per month and looked at per week, so the two have to be reconciled
 * somewhere. Counting calendar days rather than working days keeps it predictable: a
 * seven-day window is always a seventh of a 30-day month, whichever days it lands on.
 */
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

/** "9:30 AM" as minutes past midnight, for sorting a day's meetings. */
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

// --- The payload ------------------------------------------------------------------

/** A change against the previous window. `unit` decides whether it reads as 12 or 12%. */
export type Delta = {
  value: number;
  dir: "up" | "down" | "flat";
  unit: "count" | "percent" | "points";
  /** True when a rise is bad — no-shows going up is not good news. */
  inverse?: boolean;
} | null;

export type Kpi = {
  key: string;
  label: string;
  display: string;
  sub: string;
  delta: Delta;
  /** What this number actually counts, shown on hover. */
  hint: string;
  /** Where the card takes you — every headline number answers to a screen. */
  href: string;
  /** One point per day in the range, for the card's sparkline. Empty when meaningless. */
  spark: number[];
};

export type AttentionTone = "rose" | "amber" | "blue" | "emerald";

export type AttentionItem = {
  id: string;
  tone: AttentionTone;
  icon: "person" | "campaign" | "calendar" | "workload" | "accounts";
  title: string;
  detail: string;
  /** The numbers behind the alert, on one line — "3,495 sent · 6% reply · 5% bounce". */
  meta?: string;
  /**
   * The specifics, as chips: every test a campaign failed, the SDRs behind pace, the
   * meetings an AE sent back. This is what a separate panel used to hold — an alert that
   * says "underperforming" and nothing else just moves the work somewhere else.
   */
  facts?: string[];
  action: { label: string; href: string };
  /** Higher sorts first. */
  severity: number;
};

export type FunnelStage = {
  key: string;
  label: string;
  value: number;
  /** Share of the stage above it, or null for the first stage. */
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

/**
 * One campaign, and why it is or is not working.
 *
 * "Underperforming" on its own sends the head of sales to open the campaign and work it
 * out themselves, which is the job the screen was supposed to do. So every row carries the
 * reasons that earned its status, phrased as the thing to go and fix.
 */
export type CampaignHealth = {
  id: string;
  name: string;
  owner: string;
  status: "critical" | "warning" | "healthy";
  sent: number;
  replied: number;
  replyRate: number;
  prevReplyRate: number | null;
  /** Totals since the campaign began — the only form the provider reports quality in. */
  lifetimeSent: number;
  lifetimeReplyRate: number;
  /** False when nothing was sent inside the range, so the UI shows lifetime instead. */
  windowed: boolean;
  bounceRate: number;
  openRate: number;
  positive: number;
  reasons: string[];
  href: string;
};

/** What the AEs sent back, and why. */
export type AeFeedback = {
  rejected: number;
  held: number;
  rate: number;
  /** Closed out negative without ever being handed to an AE. */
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


/** The Meetings Booked breakdown — the screen the headline card opens. */
export type MeetingsBookedPayload = {
  ok: true;
  company: string;
  range: DateRange & { label: string; preset: RangePreset; comparison: string; prev: DateRange };
  kpis: Kpi[];
  /** `conversion` is null when too few people replied in that window to make a rate. */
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

/** "Good morning" / "Good afternoon" / "Good evening", in the reader's own clock. */
export function greetingFor(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * A line for the top-right of the header.
 *
 * Fixed for the day rather than random per render, so it does not flicker on every
 * refresh — and so two people looking at the same screen see the same thing.
 */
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
