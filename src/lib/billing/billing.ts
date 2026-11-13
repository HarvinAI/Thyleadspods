import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import { BillingEvent, BillingPayment, BillingPlan, BillingProfile, BillingSubscription, CreditPack } from "@/lib/models/billing";
import { CreditGrant, CreditWallet } from "@/lib/models/reveal-credits";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { DEFAULT_ALLOWANCE, walletOf } from "@/lib/enterprise/reveal";
import { BILLING_CURRENCY } from "@/lib/billing/currency";
import { markPaid } from "@/lib/enterprise/free-plan";
import { RazorpayError, rzp, rzpKeys, validOrderSignature, validSubscriptionSignature, type RzpPayment, type RzpSubscription } from "@/lib/billing/razorpay";

export const newBillingId = (p: string) => `${p}_${crypto.randomBytes(8).toString("hex")}`;
export const paise = (rupees: number) => Math.round(Number(rupees || 0) * 100);

export type PlanDoc = {
  id: string; name: string; description: string; interval: "monthly" | "yearly"; price: number; credits: number; seats: number;
  features: string[]; highlight: boolean; active: boolean; sort: number; rzpPlans: Array<{ mode: string; price: number; planId: string; currency?: string }>;
};
export type PackDoc = { id: string; name: string; credits: number; price: number; active: boolean; sort: number };
export type PlanSnapshot = { name: string; interval: "monthly" | "yearly"; price: number; credits: number; seats: number };
type SubDoc = {
  id: string; companyId: string; mode: string; planId: string; plan: PlanSnapshot; rzpSubscriptionId: string; status: string;
  currentStart: Date | null; currentEnd: Date | null; cancelAtEnd: boolean; shortUrl: string; createdBy: string; endedAt: Date | null; createdAt?: Date;
};
type PaymentDoc = {
  id: string; companyId: string; mode: string; kind: "pack" | "subscription"; status: string; amount: number; currency: string; credits: number;
  packId: string; planId: string; label: string; rzpOrderId: string; rzpPaymentId?: string; rzpSubscriptionId: string; method: string; instrument?: Instrument | null; by: string;
  paidAt: Date | null; error: string; createdAt?: Date;
};

export type Instrument = { method: string; last4: string; network: string; type: string; issuer: string; vpa: string; bank: string; wallet: string };
export type AddressDoc = { name: string; company: string; email: string; gstin: string; line1: string; line2: string; city: string; state: string; pincode: string; country: string };
export const ADDRESS_FIELDS = ["name", "company", "email", "gstin", "line1", "line2", "city", "state", "pincode", "country"] as const;

function instrumentOf(p: RzpPayment): Instrument {
  return {
    method: p.method || "", last4: p.card?.last4 || "", network: p.card?.network || "", type: p.card?.type || "", issuer: p.card?.issuer || "",
    vpa: p.vpa || "", bank: p.bank || "", wallet: p.wallet || "",
  };
}

export class BillingError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const LIVE_STATUSES = ["authenticated", "active", "pending", "halted"];
const ENDED_STATUSES = ["cancelled", "completed", "expired"];

export function planOut(p: PlanDoc) {
  return { id: p.id, name: p.name, description: p.description, interval: p.interval, price: p.price, credits: p.credits, seats: p.seats, features: p.features || [], highlight: !!p.highlight, active: p.active, sort: p.sort };
}
export function packOut(p: PackDoc) {
  return { id: p.id, name: p.name, credits: p.credits, price: p.price, active: p.active, sort: p.sort };
}
export function subOut(s: SubDoc | null) {
  if (!s) return null;
  return {
    id: s.id, planId: s.planId, plan: s.plan, status: s.status, mode: s.mode, cancelAtEnd: !!s.cancelAtEnd,
    currentStart: s.currentStart ? new Date(s.currentStart).toISOString() : null, currentEnd: s.currentEnd ? new Date(s.currentEnd).toISOString() : null,
    endedAt: s.endedAt ? new Date(s.endedAt).toISOString() : null,
  };
}
export function paymentOut(p: PaymentDoc) {
  return {
    id: p.id, kind: p.kind, status: p.status, amount: p.amount / 100, currency: p.currency, credits: p.credits, label: p.label, mode: p.mode,
    method: p.method, instrument: p.instrument || null, paymentId: p.rzpPaymentId || "", error: p.error, at: new Date(p.paidAt || p.createdAt || Date.now()).toISOString(), companyId: p.companyId, by: p.by,
  };
}

export async function catalog(activeOnly: boolean) {
  await connectDB();
  const q = activeOnly ? { active: true } : {};
  const [plans, packs] = await Promise.all([
    BillingPlan.find(q).sort({ sort: 1, price: 1 }).lean<PlanDoc[]>(),
    CreditPack.find(q).sort({ sort: 1, price: 1 }).lean<PackDoc[]>(),
  ]);
  return { plans: plans.map(planOut), packs: packs.map(packOut) };
}

export async function liveSubscription(companyId: string): Promise<SubDoc | null> {
  await connectDB();
  return BillingSubscription.findOne({ companyId, mode: rzpKeys().mode, status: { $in: LIVE_STATUSES } }).sort({ createdAt: -1 }).lean<SubDoc | null>();
}

export async function summaryFor(companyId: string) {
  await connectDB();
  const [wallet, sub, payments, cat, company, address, lastPaid] = await Promise.all([
    walletOf(companyId),
    liveSubscription(companyId),
    BillingPayment.find({ companyId, status: { $in: ["paid", "failed"] } }).sort({ createdAt: -1 }).limit(50).lean<PaymentDoc[]>(),
    catalog(true),
    EnterpriseCompany.findOne({ companyId }).select("seats name").lean<{ seats?: number; name?: string } | null>(),
    BillingProfile.findOne({ companyId }).lean<AddressDoc | null>(),
    BillingPayment.findOne({ companyId, status: "paid", instrument: { $ne: null } }).sort({ paidAt: -1 }).select("instrument kind paidAt").lean<{ instrument?: Instrument; kind: string; paidAt?: Date } | null>(),
  ]);
  const current = sub ? await BillingPlan.findOne({ id: sub.planId }).lean<PlanDoc | null>() : null;
  const k = rzpKeys();
  return {
    configured: k.configured, mode: k.mode, keyId: k.configured ? k.keyId : "", currency: BILLING_CURRENCY,
    wallet, seats: company?.seats ?? 0, companyName: company?.name || "",
    subscription: subOut(sub), payments: payments.map(paymentOut), ...cat,
    currentPlan: current ? planOut(current) : null,
    address: address ? Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, address[k] || ""])) as AddressDoc : null,
    paymentMethod: lastPaid?.instrument ? { ...lastPaid.instrument, usedFor: lastPaid.kind, at: lastPaid.paidAt ? new Date(lastPaid.paidAt).toISOString() : null } : null,
  };
}

async function rzpPlanIdFor(plan: PlanDoc): Promise<string> {
  const mode = rzpKeys().mode;
  const hit = (plan.rzpPlans || []).find((r) => r.mode === mode && r.price === plan.price && (r.currency || "INR") === BILLING_CURRENCY && r.planId);
  if (hit) return hit.planId;
  const created = await rzp.createPlan(plan.interval, `Harvin ${plan.name}`, paise(plan.price), plan.description || `${plan.credits.toLocaleString()} credits per month`)
    .catch((e: unknown) => {
      if (e instanceof RazorpayError && /currency/i.test(e.message)) throw new BillingError(`Monthly plans can't be paid in ${BILLING_CURRENCY} yet. You can still buy credit packs, or contact Harvin to start this plan.`, 409);
      throw e;
    });
  await BillingPlan.updateOne({ id: plan.id }, { $push: { rzpPlans: { mode, price: plan.price, planId: created.id, currency: BILLING_CURRENCY } } });
  return created.id;
}

export async function createPackOrder(companyId: string, actor: string, packId: string) {
  await connectDB();
  const pack = await CreditPack.findOne({ id: packId, active: true }).lean<PackDoc | null>();
  if (!pack) throw new BillingError("That credit pack is no longer available.", 404);
  const id = newBillingId("pay");
  const amount = paise(pack.price);
  if (amount < 100) throw new BillingError("This pack's price is too low to charge.");
  const order = await rzp.createOrder(amount, id, { companyId, packId: pack.id, billingId: id, kind: "pack" });
  await BillingPayment.create({
    id, companyId, mode: rzpKeys().mode, kind: "pack", status: "created", amount, currency: BILLING_CURRENCY, credits: pack.credits, packId: pack.id,
    label: `${pack.name} · ${pack.credits.toLocaleString()} credits`, rzpOrderId: order.id, by: actor,
  });
  return { orderId: order.id, amount, currency: order.currency || BILLING_CURRENCY, label: `${pack.credits.toLocaleString()} credits` };
}

async function addTopup(companyId: string, credits: number, note: string, by: string) {
  await walletOf(companyId);
  await CreditWallet.updateOne({ companyId }, { $inc: { topupLeft: credits } });
  await CreditGrant.create({ companyId, amount: credits, note, by });
}

async function settleOrder(orderId: string, payment: RzpPayment): Promise<{ applied: boolean; status: string }> {
  await connectDB();
  const doc = await BillingPayment.findOne({ rzpOrderId: orderId }).lean<PaymentDoc | null>();
  if (!doc) return { applied: false, status: "unknown" };
  if (doc.status === "paid") return { applied: false, status: "paid" };
  let p = payment;
  if (p.status === "authorized") p = await rzp.capture(p.id, doc.amount).catch(() => p);
  if (p.status !== "captured") {
    if (p.status === "failed") await BillingPayment.updateOne({ id: doc.id, status: "created" }, { $set: { status: "failed", error: p.error_description || "Payment failed", rzpPaymentId: p.id } });
    return { applied: false, status: p.status };
  }
  if (p.amount !== doc.amount || (p.order_id && p.order_id !== orderId)) throw new BillingError("Payment does not match the order.", 409);
  const claimed = await BillingPayment.findOneAndUpdate(
    { id: doc.id, status: { $ne: "paid" } },
    { $set: { status: "paid", rzpPaymentId: p.id, method: p.method || "", instrument: instrumentOf(p), paidAt: new Date(), error: "" } },
    { new: true },
  ).lean<PaymentDoc | null>();
  if (!claimed) return { applied: false, status: "paid" };
  await addTopup(doc.companyId, doc.credits, `Purchased: ${doc.label} (${p.id})`, doc.by || "razorpay");
  return { applied: true, status: "paid" };
}

export async function confirmPackPayment(companyId: string, orderId: string, paymentId: string, signature: string) {
  if (!validOrderSignature(orderId, paymentId, signature)) throw new BillingError("Payment could not be verified.", 400);
  await connectDB();
  const doc = await BillingPayment.findOne({ rzpOrderId: orderId, companyId }).lean<PaymentDoc | null>();
  if (!doc) throw new BillingError("Order not found.", 404);
  const payment = await rzp.payment(paymentId);
  return settleOrder(orderId, payment);
}

export async function startSubscription(companyId: string, actor: string, planId: string) {
  await connectDB();
  const plan = await BillingPlan.findOne({ id: planId, active: true }).lean<PlanDoc | null>();
  if (!plan) throw new BillingError("That plan is no longer available.", 404);
  if (paise(plan.price) < 100) throw new BillingError("This plan's price is too low to charge.");
  const live = await liveSubscription(companyId);
  if (live) throw new BillingError(live.planId === planId ? "You are already on this plan." : "Cancel your current plan before switching to another one.", 409);
  const stale = await BillingSubscription.find({ companyId, mode: rzpKeys().mode, status: "created" }).lean<SubDoc[]>();
  for (const s of stale) {
    await rzp.cancelSubscription(s.rzpSubscriptionId, false).catch(() => null);
    await BillingSubscription.updateOne({ id: s.id }, { $set: { status: "cancelled", endedAt: new Date() } });
  }
  const rzpPlanId = await rzpPlanIdFor(plan);
  const id = newBillingId("sub");
  const snapshot: PlanSnapshot = { name: plan.name, interval: plan.interval, price: plan.price, credits: plan.credits, seats: plan.seats };
  const sub = await rzp.createSubscription(rzpPlanId, plan.interval === "yearly" ? 10 : 120, { companyId, planId: plan.id, billingId: id });
  await BillingSubscription.create({
    id, companyId, mode: rzpKeys().mode, planId: plan.id, plan: snapshot, rzpSubscriptionId: sub.id, status: sub.status || "created",
    shortUrl: sub.short_url || "", createdBy: actor,
  });
  return { subscriptionId: sub.id, label: `${plan.name} plan` };
}

async function applyPlan(companyId: string, plan: PlanSnapshot) {
  const w = await walletOf(companyId);
  await CreditWallet.updateOne({ companyId }, { $set: { monthlyAllowance: plan.credits, allowanceLeft: plan.credits, periodKey: w.periodKey } });
  if (plan.seats > 0) await EnterpriseCompany.updateOne({ companyId }, { $set: { seats: plan.seats } });
  await markPaid(companyId);
}

async function dropPlan(companyId: string) {
  if (await BillingSubscription.exists({ companyId, status: { $in: ["active", "authenticated", "pending"] } })) return;
  const w = await walletOf(companyId);
  await CreditWallet.updateOne({ companyId }, { $set: { monthlyAllowance: DEFAULT_ALLOWANCE, allowanceLeft: Math.min(w.allowanceLeft, DEFAULT_ALLOWANCE) } });
}

const toDate = (sec?: number | null) => (sec ? new Date(sec * 1000) : null);

async function syncSubscription(sub: SubDoc, remote: RzpSubscription) {
  const status = remote.status || sub.status;
  const set: Record<string, unknown> = { status };
  if (remote.current_start) set.currentStart = toDate(remote.current_start);
  if (remote.current_end) set.currentEnd = toDate(remote.current_end);
  if (ENDED_STATUSES.includes(status) && !sub.endedAt) set.endedAt = new Date();
  await BillingSubscription.updateOne({ id: sub.id }, { $set: set });
  if (ENDED_STATUSES.includes(status) || status === "halted") await dropPlan(sub.companyId);
}

async function recordCharge(sub: SubDoc, payment: RzpPayment): Promise<boolean> {
  if (payment.status !== "captured") return false;
  try {
    const before = await BillingPayment.findOneAndUpdate(
      { rzpPaymentId: payment.id },
      {
        $setOnInsert: {
          id: newBillingId("pay"), companyId: sub.companyId, mode: sub.mode, kind: "subscription", status: "paid", amount: payment.amount,
          currency: payment.currency || BILLING_CURRENCY, credits: sub.plan.credits, planId: sub.planId, label: `${sub.plan.name} plan · ${sub.plan.interval}`,
          rzpSubscriptionId: sub.rzpSubscriptionId, method: payment.method || "", instrument: instrumentOf(payment), by: sub.createdBy, paidAt: new Date(),
        },
      },
      { upsert: true, new: false },
    ).lean();
    if (before) return false;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return false;
    throw e;
  }
  await applyPlan(sub.companyId, sub.plan);
  return true;
}

export async function confirmSubscriptionPayment(companyId: string, subscriptionId: string, paymentId: string, signature: string) {
  if (!validSubscriptionSignature(paymentId, subscriptionId, signature)) throw new BillingError("Payment could not be verified.", 400);
  await connectDB();
  const sub = await BillingSubscription.findOne({ rzpSubscriptionId: subscriptionId, companyId }).lean<SubDoc | null>();
  if (!sub) throw new BillingError("Subscription not found.", 404);
  const [payment, remote] = await Promise.all([rzp.payment(paymentId), rzp.subscription(subscriptionId)]);
  const applied = await recordCharge(sub, payment);
  await syncSubscription(sub, remote);
  return { applied, status: remote.status };
}

export async function cancelSubscription(companyId: string) {
  await connectDB();
  const sub = await liveSubscription(companyId);
  if (!sub) throw new BillingError("You don't have an active plan.", 404);
  const atEnd = sub.status === "active";
  const remote = await rzp.cancelSubscription(sub.rzpSubscriptionId, atEnd);
  if (atEnd) await BillingSubscription.updateOne({ id: sub.id }, { $set: { cancelAtEnd: true } });
  await syncSubscription(sub, remote);
  return { atEnd, endsAt: sub.currentEnd ? new Date(sub.currentEnd).toISOString() : null };
}

type WebhookBody = {
  event?: string;
  payload?: {
    payment?: { entity?: RzpPayment };
    order?: { entity?: { id: string } };
    subscription?: { entity?: RzpSubscription };
  };
};

export async function handleWebhook(eventId: string, body: WebhookBody) {
  await connectDB();
  const type = String(body.event || "");
  if (eventId) {
    try {
      await BillingEvent.create({ eventId, type, mode: rzpKeys().mode });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return { duplicate: true };
      throw e;
    }
  }
  try {
    const payment = body.payload?.payment?.entity;
    const subEntity = body.payload?.subscription?.entity;
    if (subEntity?.id) {
      const sub = await BillingSubscription.findOne({ rzpSubscriptionId: subEntity.id }).lean<SubDoc | null>();
      if (!sub) return { ignored: true };
      if (type === "subscription.charged" && payment) await recordCharge(sub, payment);
      await syncSubscription(sub, subEntity);
      return { ok: true };
    }
    if (payment?.order_id && (type === "payment.captured" || type === "order.paid" || type === "payment.failed" || type === "payment.authorized")) {
      await settleOrder(payment.order_id, payment);
      return { ok: true };
    }
    return { ignored: true };
  } catch (e) {
    if (eventId) await BillingEvent.deleteOne({ eventId }).catch(() => null);
    throw e;
  }
}

export function billingErrorResponse(e: unknown): { message: string; status: number } {
  if (e instanceof BillingError) return { message: e.message, status: e.status };
  if (e instanceof RazorpayError) return { message: e.message, status: e.status >= 500 || e.status === 503 ? e.status : 400 };
  return { message: "Something went wrong with the payment. Please try again.", status: 500 };
}

export async function saveAddress(companyId: string, input: Record<string, unknown>) {
  await connectDB();
  const clean = Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, String(input[k] ?? "").trim().slice(0, k === "line1" || k === "line2" ? 160 : 80)])) as AddressDoc;
  clean.gstin = clean.gstin.toUpperCase().replace(/\s+/g, "");
  if (clean.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(clean.gstin)) throw new BillingError("That GSTIN doesn't look right. It should be 15 characters.");
  if (clean.pincode && !/^[A-Za-z0-9 -]{3,10}$/.test(clean.pincode)) throw new BillingError("Enter a valid PIN code.");
  if (!clean.name || !clean.line1 || !clean.city) throw new BillingError("Name, address and city are required.");
  await BillingProfile.updateOne({ companyId }, { $set: clean, $setOnInsert: { companyId } }, { upsert: true });
  return clean;
}

export async function receiptFor(companyId: string, id: string) {
  await connectDB();
  const p = await BillingPayment.findOne({ id, companyId, status: "paid" }).lean<PaymentDoc | null>();
  if (!p) throw new BillingError("Receipt not found.", 404);
  const [address, company] = await Promise.all([
    BillingProfile.findOne({ companyId }).lean<AddressDoc | null>(),
    EnterpriseCompany.findOne({ companyId }).select("name").lean<{ name?: string } | null>(),
  ]);
  const year = new Date(p.paidAt || p.createdAt || Date.now()).getFullYear();
  return {
    payment: paymentOut(p),
    number: `HRV-${year}-${(p.rzpPaymentId || p.id).replace(/^pay_/, "").slice(-8).toUpperCase()}`,
    billedTo: address ? Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, address[k] || ""])) : null,
    companyName: company?.name || "",
  };
}
