export const BILLING_CURRENCY = "USD";

export function money(n: number, currency = BILLING_CURRENCY, fixed = false): string {
  const c = (currency || BILLING_CURRENCY).toUpperCase();
  const v = Number(n) || 0;
  return new Intl.NumberFormat(c === "INR" ? "en-IN" : "en-US", {
    style: "currency", currency: c,
    minimumFractionDigits: fixed || v % 1 ? 2 : 0, maximumFractionDigits: 2,
  }).format(v);
}
