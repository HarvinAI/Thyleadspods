import { DEMO_MEETING_AES, DEMO_MEETING_SEEDS } from "@/lib/enterprise/sdr-demo-meetings";

export const DAY = 86_400_000;

export type ApiMeeting = {
  key: string; projectId: string; id: string; meetingId: string; client: string; meetingDate: string; meetingTime: string;
  meetingAt: number; durationMin: number; company: string; prospect: string; title: string; email: string; phone: string;
  industry: string; source: string; campaign: string; aeEmail: string; aeName: string; status: string; sdrState: string;
  link: string; platform: string; notes: string; salesRep: string; rescheduledFrom: string; createdAt: number;
};

export type Meeting = ApiMeeting & { at: number; real: boolean };

export type Ae = { email: string; name: string; title: string; pending?: boolean; team?: string };

export type StatusLabel = "Upcoming" | "Confirmed" | "Rescheduled" | "Completed" | "Cancelled" | "No-show" | "Awaiting outcome";
export type Bucket = "upcoming" | "completed" | "cancelled" | "past";

export const HELD = new Set(["done", "opportunity", "signupInitiated", "signupCompleted", "demoLinkShared", "firstTransactionDone", "postMeetingFollowups", "meetingNurture", "contractSent", "dealWon", "notInterested", "dealLost", "interested"]);

export const INDUSTRIES = [
  "SaaS", "Fintech", "E-commerce", "Food Tech", "Automotive", "Healthcare", "EdTech", "Logistics", "Manufacturing",
  "Consumer Services", "Media", "Real Estate", "Retail", "Travel", "Telecom", "Other",
];

export const SOURCES = ["Outbound", "LinkedIn", "Referral", "Conference", "Inbound", "Cold Call", "Event"];

export const PLATFORMS = ["Google Meet", "Zoom", "Microsoft Teams", "Phone Call", "Other link"];

export function parseWhen(date: string, time: string): number {
  const d = String(date || "").trim();
  if (!d) return 0;
  const t = String(time || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, mo, da] = d.split("-").map(Number);
    let h = 10, mi = 0;
    const m24 = t.match(/^(\d{1,2}):(\d{2})$/);
    const m12 = t.match(/^(\d{1,2}):?(\d{2})?\s*(am|pm)$/i);
    if (m24) { h = Number(m24[1]); mi = Number(m24[2]); }
    else if (m12) { h = Number(m12[1]) % 12 + (/pm/i.test(m12[3]) ? 12 : 0); mi = Number(m12[2] || 0); }
    return new Date(y, mo - 1, da, h, mi).getTime();
  }
  const ms = new Date(`${d} ${t}`).getTime();
  if (Number.isFinite(ms)) return ms;
  const alt = new Date(d).getTime();
  return Number.isFinite(alt) ? alt : 0;
}

export function toMeeting(m: ApiMeeting): Meeting {
  return { ...m, at: m.meetingAt || parseWhen(m.meetingDate, m.meetingTime), real: true };
}

export function statusOf(m: Meeting, now: number): StatusLabel {
  if (m.sdrState === "cancelled") return "Cancelled";
  if (m.status === "noShow") return "No-show";
  if (HELD.has(m.status)) return "Completed";
  if (m.at && m.at >= now - (m.durationMin || 30) * 60_000) {
    if (m.sdrState === "confirmed") return "Confirmed";
    if (m.sdrState === "rescheduled") return "Rescheduled";
    return "Upcoming";
  }
  if (m.sdrState === "confirmed") return "Confirmed";
  return "Awaiting outcome";
}

export function bucketOf(s: StatusLabel): Bucket {
  if (s === "Completed") return "completed";
  if (s === "Cancelled" || s === "No-show") return "cancelled";
  if (s === "Awaiting outcome") return "past";
  return "upcoming";
}

export function isFuture(m: Meeting, now: number): boolean {
  return !!m.at && m.at >= now - (m.durationMin || 30) * 60_000;
}

export function tzLabel(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone === "Asia/Kolkata" || zone === "Asia/Calcutta") return "IST";
    const part = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName");
    return part?.value || "";
  } catch {
    return "";
  }
}

export function tzName(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; }
}

export function fmtDate(ms: number): string {
  return ms ? new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "No date";
}

export function fmtTime(ms: number): string {
  return ms ? new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
}

export function fmtLong(ms: number, durationMin = 30): string {
  if (!ms) return "No date set";
  const day = new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const tz = tzLabel();
  return `${day} · ${fmtTime(ms)} – ${fmtTime(ms + durationMin * 60_000)}${tz ? ` (${tz})` : ""}`;
}

export function ymd(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function hm(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function demoEmail(name: string, company: string): string {
  return `${name.split(" ")[0].toLowerCase()}@${company.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`;
}

export function demoMeetings(now: number): Meeting[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return DEMO_MEETING_SEEDS.map((s, i) => {
    const at = today.getTime() + s.dayOffset * DAY + Math.round(s.hour * 60) * 60_000;
    const ae = DEMO_MEETING_AES.find((a) => a.name === s.ae) || DEMO_MEETING_AES[0];
    const status = s.state === "completed" ? "done" : "scheduled";
    const sdrState = s.state === "cancelled" ? "cancelled" : s.state === "confirmed" ? "confirmed" : "";
    return {
      key: `demo-${i}`, projectId: "", id: `demo-${i}`, meetingId: "", client: "", meetingDate: ymd(at), meetingTime: hm(at),
      meetingAt: at, durationMin: 30, company: s.company, prospect: s.prospect, title: s.title, email: demoEmail(s.prospect, s.company),
      phone: "", industry: s.industry, source: s.source, campaign: "Q3 Outbound", aeEmail: ae.email, aeName: ae.name, status,
      sdrState, link: s.state === "cancelled" ? "" : `https://meet.google.com/demo-${i}`, platform: "Google Meet", notes: s.notes,
      salesRep: "", rescheduledFrom: "", createdAt: at - 5 * DAY, at, real: false,
    };
  });
}

export function sortMeetings(rows: Meeting[], now: number): Meeting[] {
  return [...rows].sort((a, b) => {
    const fa = isFuture(a, now) && bucketOf(statusOf(a, now)) === "upcoming";
    const fb = isFuture(b, now) && bucketOf(statusOf(b, now)) === "upcoming";
    if (fa !== fb) return fa ? -1 : 1;
    return fa ? a.at - b.at : b.at - a.at;
  });
}
