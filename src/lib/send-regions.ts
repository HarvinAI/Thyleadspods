export type SendRegion = { key: string; label: string; flag: string; tz: string; city: string; start: string; end: string };

export const SEND_REGIONS: SendRegion[] = [
  { key: "us-east", label: "US East", flag: "🇺🇸", tz: "America/New_York", city: "New York", start: "09:00", end: "17:00" },
  { key: "us-central", label: "US Central", flag: "🇺🇸", tz: "America/Chicago", city: "Chicago", start: "09:00", end: "17:00" },
  { key: "us-west", label: "US West", flag: "🇺🇸", tz: "America/Los_Angeles", city: "San Francisco", start: "09:00", end: "17:00" },
  { key: "canada", label: "Canada", flag: "🇨🇦", tz: "America/Toronto", city: "Toronto", start: "09:00", end: "17:00" },
  { key: "brazil", label: "Brazil", flag: "🇧🇷", tz: "America/Sao_Paulo", city: "São Paulo", start: "09:00", end: "17:00" },
  { key: "uk", label: "UK & Ireland", flag: "🇬🇧", tz: "Europe/London", city: "London", start: "09:00", end: "17:00" },
  { key: "europe", label: "Central Europe", flag: "🇪🇺", tz: "Europe/Berlin", city: "Berlin", start: "09:00", end: "17:00" },
  { key: "middle-east", label: "Middle East", flag: "🇦🇪", tz: "Asia/Dubai", city: "Dubai", start: "09:00", end: "17:00" },
  { key: "india", label: "India", flag: "🇮🇳", tz: "Asia/Kolkata", city: "Bengaluru", start: "10:00", end: "18:00" },
  { key: "singapore", label: "Singapore & SEA", flag: "🇸🇬", tz: "Asia/Singapore", city: "Singapore", start: "09:00", end: "17:00" },
  { key: "japan", label: "Japan", flag: "🇯🇵", tz: "Asia/Tokyo", city: "Tokyo", start: "09:00", end: "17:00" },
  { key: "australia", label: "Australia", flag: "🇦🇺", tz: "Australia/Sydney", city: "Sydney", start: "09:00", end: "17:00" },
];

export const SEND_TIMEZONES: string[] = Array.from(new Set(["UTC", ...SEND_REGIONS.map((r) => r.tz)]));

export function regionForTz(tz: string): SendRegion | null {
  return SEND_REGIONS.find((r) => r.tz === tz) || null;
}

export function timezoneOptions(current: string): string[] {
  return current && !SEND_TIMEZONES.includes(current) ? [current, ...SEND_TIMEZONES] : SEND_TIMEZONES;
}

function offsetMinutes(tz: string, at: Date): number {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value || "GMT";
    const m = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (!m) return 0;
    const v = Number(m[2]) * 60 + Number(m[3] || 0);
    return m[1] === "-" ? -v : v;
  } catch {
    return 0;
  }
}

export function offsetLabel(tz: string, at = new Date()): string {
  const o = offsetMinutes(tz, at);
  const sign = o < 0 ? "-" : "+";
  const a = Math.abs(o);
  return `GMT${sign}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, "0")}` : ""}`;
}

function fmt12(totalMin: number): string {
  const m = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  const ap = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${ap}`;
}

function toMin(hhmm: string): number {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function sendWindowText(tz: string, start: string, end: string, viewerTz?: string): { there: string; here: string; viewerTz: string; same: boolean } {
  const now = new Date();
  const local = viewerTz || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const shift = offsetMinutes(local, now) - offsetMinutes(tz, now);
  const s = toMin(start), e = toMin(end);
  return {
    there: `${fmt12(s)} – ${fmt12(e)}`,
    here: `${fmt12(s + shift)} – ${fmt12(e + shift)}`,
    viewerTz: local,
    same: shift === 0,
  };
}
