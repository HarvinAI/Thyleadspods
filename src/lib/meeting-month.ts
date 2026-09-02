export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * Which month a meeting is in.
 *
 * `month` and `year` are stored on the record beside `meetingDate`, and nothing kept them
 * in step — so a meeting could be dated the 2nd of September and still be labelled
 * August. Master Meeting Details groups by the date and prints the label, which is how a
 * meeting genuinely happening today appeared in today's list wearing another month's
 * name. 28 records were in that state.
 *
 * The date is the fact; the label is a description of it. So the label is derived from
 * the date wherever there is one, and only falls back to what was stored when there is
 * not — a meeting with no date at all still has to be filed somewhere.
 *
 * An ISO date is read field-by-field rather than through `new Date`, because
 * `new Date("2026-09-01")` is midnight UTC and in a negative-offset timezone reports
 * August — which is the same class of bug, arrived at from the other direction.
 */
export function meetingMonthYear(
  meetingDate: string | undefined | null,
  storedMonth?: string | undefined | null,
  storedYear?: number | string | undefined | null,
): { month: string; year: number } {
  const fallback = {
    month: String(storedMonth || "").trim(),
    year: Number(storedYear) || 0,
  };

  const raw = String(meetingDate || "").trim().replace(/(\d{1,2})(st|nd|rd|th)\b/gi, "$1");
  if (!raw) return fallback;

  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const y = Number(iso[1]);
    const mIdx = Number(iso[2]) - 1;
    if (mIdx >= 0 && mIdx < 12) return { month: MONTH_NAMES[mIdx], year: y };
  }

  let d = new Date(raw);
  if (!Number.isFinite(d.getTime())) {
    const m = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (m) {
      let yy = Number(m[3]);
      if (yy < 100) yy += 2000;
      d = new Date(yy, Number(m[1]) - 1, Number(m[2]));
    }
  }
  if (!Number.isFinite(d.getTime())) return fallback;
  return { month: MONTH_NAMES[d.getMonth()], year: d.getFullYear() };
}
