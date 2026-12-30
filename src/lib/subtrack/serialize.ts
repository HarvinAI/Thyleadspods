import type { ClientDoc, InvoiceDoc, SubscriptionDoc } from "@/lib/subtrack/db";
import { isMonth, monthOf } from "@/lib/subtrack/invoice-files";
import type { ClientJSON, InvoiceJSON, SubscriptionJSON } from "@/lib/subtrack/types";

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : new Date(String(d || 0)).toISOString());

export const subscriptionJSON = (d: SubscriptionDoc): SubscriptionJSON => ({
  id: String(d._id), name: d.name, vendor: d.vendor, account: d.account ?? null, amount: Number(d.amount) || 0, currency: d.currency, cycle: d.cycle,
  billingDay: d.billingDay, notes: d.notes ?? null, paidUntil: d.paidUntil ?? null, createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt),
});

export const clientJSON = (d: ClientDoc): ClientJSON => ({
  id: String(d._id), name: d.name, model: d.model, geography: d.geography || "", billingStyle: d.billingStyle, paymentTerms: d.paymentTerms,
  contractStart: d.contractStart ?? null, contractEnd: d.contractEnd ?? null, autoRenew: !!d.autoRenew, infraCost: Number(d.infraCost) || 0,
  billingAmount: Number(d.billingAmount) || 0, currency: d.currency, additionalBilling: d.additionalBilling ?? null, meetingTarget: Number(d.meetingTarget) || 0, targetVolume: Number(d.targetVolume) || 0,
  contacts: Array.isArray(d.contacts) ? d.contacts : [], notes: d.notes ?? null, createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt),
});

export const invoiceJSON = (d: InvoiceDoc, subscriptionName?: string | null): InvoiceJSON => ({
  id: String(d._id), subscriptionId: d.subscriptionId ? String(d.subscriptionId) : null, ...(subscriptionName !== undefined ? { subscriptionName } : {}),
  filename: d.filename, contentType: d.contentType, size: d.size, uploadedAt: iso(d.uploadedAt), month: isMonth(d.month) ? d.month : monthOf(new Date(iso(d.uploadedAt))),
});
