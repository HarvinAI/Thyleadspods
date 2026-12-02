export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

type Targeted = { monthlyTargets?: Record<string, number> };

export const monthKey = (year: number, monthIndex: number) => `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

export function targetIsSet(p: Targeted, year: number, monthIndex: number): boolean {
  return typeof (p.monthlyTargets || {})[monthKey(year, monthIndex)] === "number";
}

export function targetForMonth(p: Targeted, year: number, monthIndex: number): number {
  const v = (p.monthlyTargets || {})[monthKey(year, monthIndex)];
  return typeof v === "number" ? v : 0;
}

function indexes(monthNames: string[], year: number): Array<[number, number]> {
  const idx = monthNames.map((m) => MONTH_NAMES.indexOf(m)).filter((i) => i >= 0);
  if (idx.length) return idx.map((i) => [year, i]);
  const now = new Date();
  return [[now.getFullYear(), now.getMonth()]];
}

export function targetForMonths(p: Targeted, monthNames: string[], year: number): number {
  return indexes(monthNames, year).reduce((sum, [y, i]) => sum + targetForMonth(p, y, i), 0);
}

export function anyTargetSet(p: Targeted, monthNames: string[], year: number): boolean {
  return indexes(monthNames, year).some(([y, i]) => targetIsSet(p, y, i));
}

export function singleMonthKey(monthNames: string[], year: number): string | null {
  if (monthNames.length !== 1) return null;
  const i = MONTH_NAMES.indexOf(monthNames[0]);
  return i >= 0 ? monthKey(year, i) : null;
}

export function currentMonthTarget(p: Targeted, now: Date = new Date()): number {
  return targetForMonth(p, now.getFullYear(), now.getMonth());
}

export function targetForLabel(p: Targeted, label: string): number {
  const [m, y] = String(label || "").trim().split(/\s+/);
  const i = MONTH_NAMES.indexOf(m);
  return i >= 0 && /^\d{4}$/.test(y || "") ? targetForMonth(p, Number(y), i) : currentMonthTarget(p);
}
