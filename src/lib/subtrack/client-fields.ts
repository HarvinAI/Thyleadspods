import type { Contact } from "@/lib/subtrack/db";

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T) => (allowed.includes(v as T) ? (v as T) : fallback);
const contacts = (raw: unknown): Contact[] => (Array.isArray(raw) ? raw : [])
  .map((c) => ({ name: String((c as Contact)?.name || "").trim(), email: String((c as Contact)?.email || "").trim() }))
  .filter((c) => c.name || c.email);
const dateOrNull = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : null);

export function clientFields(b: Record<string, unknown>, full: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const has = (k: string) => full || b[k] !== undefined;
  if (has("name")) out.name = String(b.name || "").trim();
  if (has("model")) out.model = pick(b.model, ["retainer", "paper_appointment"] as const, "retainer");
  if (has("geography")) out.geography = String(b.geography || "").trim();
  if (has("billingStyle")) out.billingStyle = pick(b.billingStyle, ["monthly", "quarterly", "pilot"] as const, "monthly");
  if (has("paymentTerms")) out.paymentTerms = pick(b.paymentTerms, ["due_on_receipt", "net_15", "net_30"] as const, "net_30");
  if (has("contractStart")) out.contractStart = dateOrNull(b.contractStart);
  if (has("contractEnd")) out.contractEnd = dateOrNull(b.contractEnd);
  if (has("autoRenew")) out.autoRenew = !!b.autoRenew;
  if (has("infraCost")) out.infraCost = Number(b.infraCost) || 0;
  if (has("billingAmount")) out.billingAmount = Number(b.billingAmount) || 0;
  if (has("currency")) out.currency = b.currency === "INR" ? "INR" : "USD";
  if (has("additionalBilling")) out.additionalBilling = String(b.additionalBilling || "").trim() || null;
  if (has("meetingTarget")) out.meetingTarget = Number(b.meetingTarget) || 0;
  if (has("targetVolume")) out.targetVolume = Math.max(0, Math.round(Number(b.targetVolume) || 0));
  if (has("contacts")) out.contacts = contacts(b.contacts);
  if (has("notes")) out.notes = String(b.notes || "").trim() || null;
  return out;
}
