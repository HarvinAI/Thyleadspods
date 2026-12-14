const todayUTC = (from = new Date()) => new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));

function dateForMonth(year: number, month: number, billingDay: number): Date {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(billingDay, lastDay)));
}

export function nextRenewal(billingDay: number, from = new Date()): Date {
  const today = todayUTC(from);
  let year = today.getUTCFullYear();
  let month = today.getUTCMonth();
  let candidate = dateForMonth(year, month, billingDay);
  if (candidate.getTime() < today.getTime()) {
    month += 1;
    if (month > 11) { month = 0; year += 1; }
    candidate = dateForMonth(year, month, billingDay);
  }
  return candidate;
}

export const daysUntil = (date: Date, from = new Date()) => Math.round((todayUTC(date).getTime() - todayUTC(from).getTime()) / 86_400_000);
export const ymd = (date: Date) => date.toISOString().slice(0, 10);
export const formatDate = (date: Date) => date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
