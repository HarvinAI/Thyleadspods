/**
 * One way to turn whatever a meeting's date says into a day.
 *
 * Meeting dates arrive from three places — a date picker, a spreadsheet column somebody
 * typed by hand, and an importer — so "2026-09-14", "14/09/2026" and "Sep 14th, 2026" are
 * all the same day and none of them sort against each other. Every screen that groups by
 * day needs the same answer, and Master Meetings had the only copy of it.
 */

/** Today, as the key every other date is compared against. */
export function todayKey(now: Date = new Date()): string {
  return keyOf(now);
}

function keyOf(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** A free-form date as YYYY-MM-DD, or "" when it cannot be read as a date at all. */
export function dayKey(raw: string | undefined | null): string {
  const s = String(raw || "").trim().replace(/(\d{1,2})(st|nd|rd|th)\b/gi, "$1");
  if (!s) return "";
  let d = new Date(s);
  if (!Number.isFinite(d.getTime())) {
    // Day-first and month-first both show up in imported sheets; the match is read as
    // month-first because that is what the existing importers produce.
    const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (m) {
      const mm = Number(m[1]);
      const dd = Number(m[2]);
      let yy = Number(m[3]);
      if (yy < 100) yy += 2000;
      d = new Date(yy, mm - 1, dd);
    }
  }
  if (!Number.isFinite(d.getTime())) return "";
  return keyOf(d);
}

/** The day `delta` days from this one — negative goes back. */
export function shiftDay(key: string, delta: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + delta);
  return keyOf(dt);
}

/** A day key as a local Date at midnight — never `new Date("2026-09-14")`, which is UTC. */
export function dayKeyToDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

/** How many days the range covers, counting both ends. */
export function daysInRange(from: string, to: string): number {
  const a = dayKeyToDate(from).getTime();
  const b = dayKeyToDate(to).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

/** "Sep 8 – Sep 14, 2026", collapsing the parts the two ends share. */
export function rangeLabel(from: string, to: string): string {
  const a = dayKeyToDate(from);
  const b = dayKeyToDate(to);
  const mon = (d: Date) => d.toLocaleDateString("en-US", { month: "short" });
  if (from === to) return `${mon(a)} ${a.getDate()}, ${a.getFullYear()}`;
  if (a.getFullYear() !== b.getFullYear()) {
    return `${mon(a)} ${a.getDate()}, ${a.getFullYear()} – ${mon(b)} ${b.getDate()}, ${b.getFullYear()}`;
  }
  if (a.getMonth() === b.getMonth()) return `${mon(a)} ${a.getDate()} – ${b.getDate()}, ${b.getFullYear()}`;
  return `${mon(a)} ${a.getDate()} – ${mon(b)} ${b.getDate()}, ${b.getFullYear()}`;
}
