import type { AeMeeting } from "@/lib/enterprise/ae-meetings";

export type KindKey = "discovery" | "evaluation" | "solutioning" | "proposal" | "negotiation" | "ae_other" | "internal" | "google";

export const KIND_ORDER: KindKey[] = ["discovery", "evaluation", "solutioning", "proposal", "negotiation", "ae_other", "internal", "google"];

export const KIND_LABEL: Record<KindKey, string> = {
  discovery: "Discovery Call (Booked by SDR)",
  evaluation: "AE Booked – Evaluation",
  solutioning: "AE Booked – Solutioning",
  proposal: "AE Booked – Proposal",
  negotiation: "AE Booked – Negotiation",
  ae_other: "AE Booked – Other stages",
  internal: "Internal Call / Meeting",
  google: "Google Calendar",
};

export const DEFAULT_COLORS: Record<KindKey, string> = {
  discovery: "#C94C1E",
  evaluation: "#2F7D5B",
  solutioning: "#3A5F8F",
  proposal: "#8A6A3B",
  negotiation: "#9E3A3A",
  ae_other: "#6B6158",
  internal: "#8A7E70",
  google: "#2E7680",
};

export const SWATCHES = ["#C94C1E", "#2F7D5B", "#3A5F8F", "#8A6A3B", "#9E3A3A", "#6B6158", "#8A7E70", "#2E7680", "#1A1714", "#B7791F", "#6B4E9B", "#A0457A"];

export function kindOf(m: Pick<AeMeeting, "source" | "stage">): KindKey {
  if (m.source === "google") return "google";
  if (m.source === "internal") return "internal";
  if (m.source === "sdr") return "discovery";
  if (m.stage === "evaluation" || m.stage === "solutioning" || m.stage === "proposal" || m.stage === "negotiation") return m.stage;
  return "ae_other";
}

export function colorsKey(email: string): string {
  return `ae.calendarColors.${email || "me"}`;
}

export function loadColors(email: string): Record<KindKey, string> {
  try {
    const raw = localStorage.getItem(colorsKey(email));
    if (!raw) return { ...DEFAULT_COLORS };
    const parsed = JSON.parse(raw) as Partial<Record<KindKey, string>>;
    const out = { ...DEFAULT_COLORS };
    for (const k of KIND_ORDER) if (typeof parsed[k] === "string" && /^#[0-9a-f]{6}$/i.test(parsed[k] as string)) out[k] = parsed[k] as string;
    return out;
  } catch {
    return { ...DEFAULT_COLORS };
  }
}

export function saveColors(email: string, colors: Record<KindKey, string>): void {
  try { localStorage.setItem(colorsKey(email), JSON.stringify(colors)); } catch {}
}

export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function startOfWeek(d: Date): Date {
  const x = startOfDay(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function subLine(m: AeMeeting): string {
  if (m.source === "sdr") return `Booked by ${m.bookedByName}${m.bookedByName ? " (SDR)" : ""}`;
  if (m.source === "google") return m.prospect || "From your Google Calendar";
  if (m.source === "internal") return m.attendees || m.meetingType || "Internal";
  return m.stage ? `Stage: ${m.stage.charAt(0).toUpperCase()}${m.stage.slice(1).replace("_", " ")}` : m.meetingType;
}
