export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type Targeted = { monthlyTargetInternal?: number; monthlyTargets?: Record<string, number> };

export const monthKey = (year: number, monthIndex: number) => `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

export function targetForMonth(p: Targeted, year: number, monthIndex: number): number {
  const map = p.monthlyTargets || {};
  const key = monthKey(year, monthIndex);
  if (typeof map[key] === "number") return map[key];
  const earlier = Object.keys(map).filter((k) => /^\d{4}-\d{2}$/.test(k) && k < key && typeof map[k] === "number").sort();
  if (earlier.length) return map[earlier[earlier.length - 1]];
  return p.monthlyTargetInternal || 0;
}

export function targetForMonths(p: Targeted, monthNames: string[], year: number): number {
  const idx = monthNames.map((m) => MONTH_NAMES.indexOf(m)).filter((i) => i >= 0);
  if (!idx.length) {
    const now = new Date();
    return targetForMonth(p, now.getFullYear(), now.getMonth());
  }
  return idx.reduce((sum, i) => sum + targetForMonth(p, year, i), 0);
}

export function singleMonthKey(monthNames: string[], year: number): string | null {
  if (monthNames.length !== 1) return null;
  const i = MONTH_NAMES.indexOf(monthNames[0]);
  return i >= 0 ? monthKey(year, i) : null;
}

export function currentMonthTarget(p: Targeted, now: Date = new Date()): number {
  return targetForMonth(p, now.getFullYear(), now.getMonth());
}
