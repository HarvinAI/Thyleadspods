const MONTH_INDEX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

export function monthYearIso(monthRaw: unknown, yearRaw: unknown): string {
  const mo = MONTH_INDEX[String(monthRaw ?? "").trim().toLowerCase().slice(0, 3)];
  const y = Number(String(yearRaw ?? "").replace(/[^0-9]/g, ""));
  if (mo === undefined || !y || y < 1990 || y > 2100) return "";
  return `${y}-${String(mo + 1).padStart(2, "0")}-01`;
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
