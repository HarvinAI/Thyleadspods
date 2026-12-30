export type SubscriptionJSON = {
  id: string; name: string; vendor: string; account: string | null; amount: number; currency: string; cycle: string; billingDay: number;
  notes: string | null; paidUntil: string | null; createdAt: string; updatedAt: string;
};
export type Contact = { name: string; email: string };
export type ClientJSON = {
  id: string; name: string; model: string; geography: string; billingStyle: string; paymentTerms: string; contractStart: string | null; contractEnd: string | null;
  autoRenew: boolean; infraCost: number; billingAmount: number; currency: string; additionalBilling: string | null; meetingTarget: number; targetVolume: number; contacts: Contact[];
  notes: string | null; createdAt: string; updatedAt: string;
};
export type InvoiceJSON = { id: string; subscriptionId: string | null; subscriptionName?: string | null; filename: string; contentType: string; size: number; uploadedAt: string; month: string };
export type Meeting = {
  id: string; client: string; company: string; contact: string; title: string; rep: string; date: string; ym: string; time: string; status: string; source: string; geo: string;
};
