
export function todayKey(now: Date = new Date()): string {
  return keyOf(now);
}

function keyOf(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function dayKey(raw: string | undefined | null): string {
  const s = String(raw || "").trim().replace(/(\d{1,2})(st|nd|rd|th)\b/gi, "$1");
  if (!s) return "";
  let d = new Date(s);
  if (!Number.isFinite(d.getTime())) {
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

export function shiftDay(key: string, delta: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + delta);
  return keyOf(dt);
}

export function dayKeyToDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

export function daysInRange(from: string, to: string): number {
  const a = dayKeyToDate(from).getTime();
  const b = dayKeyToDate(to).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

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
