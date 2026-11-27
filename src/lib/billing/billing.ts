import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import { BillingEvent, BillingPayment, BillingPlan, BillingProfile, BillingSubscription, CreditPack } from "@/lib/models/billing";
import { CreditWallet } from "@/lib/models/reveal-credits";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { walletOf } from "@/lib/enterprise/reveal";
import { addLot, setBillingAllowance, setCalendarAllowance } from "@/lib/enterprise/wallet";
import { CREDIT_PACK, CREDIT_PACKS, PAID_TIERS, PLAN_TIERS, type TierKey } from "@/lib/enterprise/pricing";
import { BILLING_CURRENCY } from "@/lib/billing/currency";
import { sellerFor } from "@/lib/billing/seller";
import { cleanGstin, isGstin, stateFromGstin } from "@/lib/billing/gstin";
import { inrFromUsd, usdToInr } from "@/lib/billing/fx";
import { canUse, setTier, tierFor } from "@/lib/enterprise/free-plan";
import Notification from "@/lib/models/notification";
import { sendHtmlEmail } from "@/lib/mailer";
import { RazorpayError, rzp, rzpKeys, validOrderSignature, validSubscriptionSignature, type RzpPayment, type RzpSubscription } from "@/lib/billing/razorpay";

export const newBillingId = (p: string) => `${p}_${crypto.randomBytes(8).toString("hex")}`;
export const paise = (rupees: number) => Math.round(Number(rupees || 0) * 100);

export type PlanDoc = {
  id: string; name: string; description: string; interval: "monthly" | "yearly"; price: number; credits: number; seats: number;
  features: string[]; highlight: boolean; active: boolean; sort: number; rzpPlans: Array<{ mode: string; price: number; planId: string; currency?: string }>; tier?: string;
};
export type PackDoc = { id: string; name: string; credits: number; price: number; active: boolean; sort: number; months?: number };
export type PlanSnapshot = { name: string; interval: "monthly" | "yearly"; price: number; credits: number; seats: number; currency?: string; usdPrice?: number; tier?: string };
type SubDoc = {
  id: string; companyId: string; mode: string; planId: string; plan: PlanSnapshot; rzpSubscriptionId: string; status: string;
  currentStart: Date | null; currentEnd: Date | null; cancelAtEnd: boolean; shortUrl: string; createdBy: string; endedAt: Date | null; createdAt?: Date;
  pendingPlanId?: string; pendingRzpPlanId?: string; pendingPlan?: PlanSnapshot | null; prepaid?: boolean; reminderSentAt?: Date | null;
};
type PaymentDoc = {
  id: string; companyId: string; mode: string; kind: "pack" | "subscription" | "plan"; status: string; amount: number; currency: string; credits: number;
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
  return { id: p.id, name: p.name, description: p.description, interval: p.interval, price: p.price, credits: p.credits, seats: p.seats, features: p.features || [], highlight: !!p.highlight, active: p.active, sort: p.sort, tier: p.tier || "" };
}
export function packOut(p: PackDoc) {
  return { id: p.id, name: p.name, credits: p.credits, price: p.price, active: p.active, sort: p.sort, months: p.months ?? CREDIT_PACK.months };
}
export function subOut(s: SubDoc | null) {
  if (!s) return null;
  return {
    id: s.id, planId: s.planId, plan: s.plan, status: s.status, mode: s.mode, cancelAtEnd: !!s.cancelAtEnd,
    currentStart: s.currentStart ? new Date(s.currentStart).toISOString() : null, currentEnd: s.currentEnd ? new Date(s.currentEnd).toISOString() : null,
    endedAt: s.endedAt ? new Date(s.endedAt).toISOString() : null,
    pendingPlanId: s.pendingPlanId || "", pendingPlan: s.pendingPlan || null, prepaid: !!s.prepaid,
  };
}
export function paymentOut(p: PaymentDoc) {
  return {
    id: p.id, kind: p.kind, status: p.status, amount: p.amount / 100, currency: p.currency, credits: p.credits, label: p.label, mode: p.mode,
    method: p.method, instrument: p.instrument || null, paymentId: p.rzpPaymentId || "", error: p.error, at: new Date(p.paidAt || p.createdAt || Date.now()).toISOString(), companyId: p.companyId, by: p.by,
  };
}

const CATALOG_VERSION = "catalog:harvin-2026-11-27";
let catalogReady: Promise<void> | null = null;

export function ensureCatalog(): Promise<void> {
  if (!catalogReady) catalogReady = syncCatalog().catch((e) => { catalogReady = null; throw e; });
  return catalogReady;
}

async function syncCatalog() {
  await connectDB();
  if (await BillingEvent.exists({ eventId: CATALOG_VERSION })) return;
  const plans = PAID_TIERS.flatMap((t, i) => [
    { id: `plan_${t.key}_monthly`, name: t.name, tier: t.key, interval: "monthly", price: t.monthlyUsd || 0, credits: t.credits || 0, sort: i * 2 },
    { id: `plan_${t.key}_yearly`, name: t.name, tier: t.key, interval: "yearly", price: (t.annualUsd || 0) * 12, credits: (t.credits || 0) * 12, sort: i * 2 + 1 },
  ].map((p) => ({ ...p, description: t.blurb, features: t.inclusions, highlight: !!t.highlight, seats: 0, active: true })));
  for (const p of plans) await BillingPlan.updateOne({ id: p.id }, { $set: p, $setOnInsert: { rzpPlans: [] } }, { upsert: true });
  await BillingPlan.updateMany({ id: { $nin: plans.map((p) => p.id) } }, { $set: { active: false } });
  for (const [i, k] of CREDIT_PACKS.entries()) await CreditPack.updateOne({ id: k.id }, { $set: { name: k.name, credits: k.credits, price: k.priceUsd, months: k.months, active: true, sort: i } }, { upsert: true });
  await CreditPack.updateMany({ id: { $nin: CREDIT_PACKS.map((k) => k.id) } }, { $set: { active: false } });
  await BillingEvent.create({ eventId: CATALOG_VERSION, type: "catalog", mode: "" }).catch(() => null);
}

export async function catalog(activeOnly: boolean) {
  await connectDB();
  await ensureCatalog().catch(() => undefined);
  const q = activeOnly ? { active: true } : {};
  const [plans, packs] = await Promise.all([
    BillingPlan.find(q).sort({ sort: 1, price: 1 }).lean<PlanDoc[]>(),
    CreditPack.find(q).sort({ sort: 1, price: 1 }).lean<PackDoc[]>(),
  ]);
  return { plans: plans.map(planOut), packs: packs.map(packOut) };
}

export async function liveSubscription(companyId: string): Promise<SubDoc | null> {
  await connectDB();
  const sub = await BillingSubscription.findOne({ companyId, mode: rzpKeys().mode, status: { $in: LIVE_STATUSES } }).sort({ createdAt: -1 }).lean<SubDoc | null>();
  if (sub?.prepaid && sub.currentEnd && new Date(sub.currentEnd).getTime() <= Date.now()) {
    await expirePrepaid(sub);
    return null;
  }
  return sub;
}

const PREPAID_MONTHS = (interval: string) => (interval === "yearly" ? 12 : 1);
const addMonths = (from: Date, n: number) => { const d = new Date(from); d.setMonth(d.getMonth() + n); return d; };
const REMIND_DAYS = 3;

async function expirePrepaid(sub: SubDoc) {
  const done = await BillingSubscription.updateOne({ id: sub.id, status: "active" }, { $set: { status: "completed", endedAt: new Date() } });
  if (done.modifiedCount === 1) await dropPlan(sub.companyId);
}

async function createPlanOrder(companyId: string, actor: string, plan: PlanDoc, ctx: PriceCtx) {
  const id = newBillingId("pay");
  const amount = paise(localPrice(plan.price, ctx));
  const term = plan.interval === "yearly" ? "1 year" : "1 month";
  const order = await rzp.createOrder(amount, id, { companyId, planId: plan.id, billingId: id, kind: "plan", usdPrice: String(plan.price), fxRate: String(ctx.rate) }, ctx.currency);
  await BillingPayment.create({
    id, companyId, mode: rzpKeys().mode, kind: "plan", status: "created", amount, currency: ctx.currency, credits: plan.credits, planId: plan.id,
    label: `${plan.name} plan · ${term}, paid upfront`, rzpOrderId: order.id, by: actor,
  });
  return { orderId: order.id, amount, currency: order.currency || ctx.currency, label: `${plan.name} plan · ${term}`, prepaid: true as const, scheduled: false as const };
}

async function activatePrepaid(doc: PaymentDoc) {
  const plan = await BillingPlan.findOne({ id: doc.planId }).lean<PlanDoc | null>();
  if (!plan) return;
  const snap: PlanSnapshot = { name: plan.name, interval: plan.interval, price: doc.amount / 100, credits: plan.credits, seats: plan.seats, currency: (doc.currency === "INR" ? "INR" : "USD"), usdPrice: plan.price, tier: tierKeyOf(plan.tier) };
  const months = PREPAID_MONTHS(plan.interval);
  const now = new Date();
  const live = await liveSubscription(doc.companyId);
  if (live?.prepaid && live.planId === plan.id) {
    const from = live.currentEnd && new Date(live.currentEnd) > now ? new Date(live.currentEnd) : now;
    await BillingSubscription.updateOne({ id: live.id }, { $set: { currentEnd: addMonths(from, months), cancelAtEnd: false, reminderSentAt: null, plan: snap } });
    await BillingPayment.updateOne({ id: doc.id }, { $set: { rzpSubscriptionId: live.rzpSubscriptionId } });
    await applyPlan(doc.companyId, snap);
    return;
  }
  if (live?.prepaid) await BillingSubscription.updateOne({ id: live.id }, { $set: { status: "completed", endedAt: now } });
  const subId = newBillingId("sub");
  await BillingSubscription.create({
    id: subId, companyId: doc.companyId, mode: doc.mode, planId: plan.id, plan: snap, rzpSubscriptionId: `prepaid_${doc.id}`, status: "active", prepaid: true,
    currentStart: now, currentEnd: addMonths(now, months), createdBy: doc.by,
  });
  await BillingPayment.updateOne({ id: doc.id }, { $set: { rzpSubscriptionId: `prepaid_${doc.id}` } });
  await applyPlan(doc.companyId, snap);
}

export async function sweepPrepaid(): Promise<{ expired: number; reminded: number }> {
  await connectDB();
  const now = new Date();
  let expired = 0, reminded = 0;
  for (const s of await BillingSubscription.find({ prepaid: true, status: "active", currentEnd: { $lte: now } }).limit(200).lean<SubDoc[]>()) {
    await expirePrepaid(s);
    expired += 1;
  }
  const soon = await BillingSubscription.find({ prepaid: true, status: "active", cancelAtEnd: { $ne: true }, reminderSentAt: null, currentEnd: { $gt: now, $lte: new Date(now.getTime() + REMIND_DAYS * 86_400_000) } }).limit(200).lean<SubDoc[]>();
  for (const s of soon) {
    const claimed = await BillingSubscription.updateOne({ id: s.id, reminderSentAt: null }, { $set: { reminderSentAt: now } });
    if (claimed.modifiedCount !== 1 || !s.createdBy) continue;
    const ends = new Date(s.currentEnd as Date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    const text = `Your ${s.plan?.name || "Harvin"} plan ends on ${ends}. Renew it on the Billing page to keep your monthly credits and features.`;
    await Notification.create({ forRole: "pod", forUserEmail: s.createdBy, kind: "plan-renewal", important: true, message: text, actionLabel: "Renew plan", actionUrl: "/billing", meta: { companyId: s.companyId, subscriptionId: s.id } }).catch(() => undefined);
    await sendHtmlEmail({ to: s.createdBy, subject: `Your Harvin ${s.plan?.name || ""} plan ends on ${ends}`.replace("  ", " "), html: `<p>Hi,</p><p>${text}</p><p>Open Harvin, go to Billing and choose Renew. If you don't renew, the workspace moves to the Free plan on ${ends}.</p><p>Harvin</p>` }).catch(() => undefined);
    reminded += 1;
  }
  return { expired, reminded };
}

let sweeping = false;
export function startBillingSweep() {
  if (sweeping) return;
  sweeping = true;
  const run = () => { void sweepPrepaid().catch((e) => console.error("[billing] prepaid sweep failed:", e instanceof Error ? e.message : e)); };
  setTimeout(run, 30_000).unref?.();
  setInterval(run, 60 * 60_000).unref?.();
}

export type PriceCtx = { currency: "USD" | "INR"; rate: number; rateAt: string | null };

export const isIndiaCountry = (c: unknown) => /^india$/i.test(String(c ?? "").trim());

export async function pricingFor(companyId: string): Promise<PriceCtx> {
  await connectDB();
  const prof = await BillingProfile.findOne({ companyId }).select("country").lean<{ country?: string } | null>();
  if (!prof || !isIndiaCountry(prof.country)) return { currency: "USD", rate: 1, rateAt: null };
  try {
    const r = await usdToInr();
    return { currency: "INR", rate: r.rate, rateAt: r.at.toISOString() };
  } catch (e) {
    throw new BillingError(e instanceof Error ? e.message : "The rupee exchange rate isn't available right now.", 503);
  }
}

export const localPrice = (usd: number, ctx: PriceCtx) => (ctx.currency === "INR" ? inrFromUsd(usd, ctx.rate) : usd);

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
  const ctx = await pricingFor(companyId).catch(() => ({ currency: "USD", rate: 1, rateAt: null }) as PriceCtx);
  return {
    configured: k.configured, mode: k.mode, keyId: k.configured ? k.keyId : "", currency: "USD", chargeCurrency: ctx.currency, fx: ctx.currency === "INR" ? { rate: ctx.rate, at: ctx.rateAt } : null,
    wallet, seats: company?.seats ?? 0, companyName: company?.name || "",
    subscription: subOut(sub), payments: payments.map(paymentOut),
    plans: cat.plans.map((p) => ({ ...p, price: p.price, usdPrice: p.price, chargePrice: localPrice(p.price, ctx) })),
    packs: cat.packs.map((p) => ({ ...p, price: p.price, usdPrice: p.price, chargePrice: localPrice(p.price, ctx) })),
    currentPlan: current ? planOut(current) : null,
    tier: await tierFor(companyId),
    address: address ? Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, address[k] || ""])) as AddressDoc : null,
    paymentMethod: lastPaid?.instrument ? { ...lastPaid.instrument, usedFor: lastPaid.kind, at: lastPaid.paidAt ? new Date(lastPaid.paidAt).toISOString() : null } : null,
  };
}

async function rzpPlanIdFor(plan: PlanDoc, ctx: PriceCtx): Promise<string> {
  const mode = rzpKeys().mode;
  const price = localPrice(plan.price, ctx);
  const hit = (plan.rzpPlans || []).find((r) => r.mode === mode && r.price === price && (r.currency || "INR") === ctx.currency && r.planId);
  if (hit) return hit.planId;
  const created = await rzp.createPlan(plan.interval, `Harvin ${plan.name}`, paise(price), plan.description || `${plan.credits.toLocaleString()} credits per month`, ctx.currency)
    .catch((e: unknown) => {
      if (e instanceof RazorpayError && /currency/i.test(e.message)) throw new BillingError(`Monthly plans can't be paid in ${ctx.currency} yet. You can still buy credit packs, or contact Harvin to start this plan.`, 409);
      throw e;
    });
  await BillingPlan.updateOne({ id: plan.id }, { $push: { rzpPlans: { mode, price, planId: created.id, currency: ctx.currency } } });
  return created.id;
}

export async function createPackOrder(companyId: string, actor: string, packId: string) {
  await connectDB();
  const pack = await CreditPack.findOne({ id: packId, active: true }).lean<PackDoc | null>();
  if (!pack) throw new BillingError("That credit pack is no longer available.", 404);
  if (!(await canUse(companyId, "creditPacks"))) throw new BillingError("Credit packs are available on paid plans. Choose a plan first, then top up any time.", 403);
  const ctx = await pricingFor(companyId);
  const id = newBillingId("pay");
  const amount = paise(localPrice(pack.price, ctx));
  if (amount < 100) throw new BillingError("This pack's price is too low to charge.");
  const order = await rzp.createOrder(amount, id, { companyId, packId: pack.id, billingId: id, kind: "pack", usdPrice: String(pack.price), fxRate: String(ctx.rate) }, ctx.currency);
  await BillingPayment.create({
    id, companyId, mode: rzpKeys().mode, kind: "pack", status: "created", amount, currency: ctx.currency, credits: pack.credits, packId: pack.id,
    label: `${pack.name} · ${pack.credits.toLocaleString()} credits`, rzpOrderId: order.id, by: actor,
  });
  return { orderId: order.id, amount, currency: order.currency || ctx.currency, label: `${pack.credits.toLocaleString()} credits` };
}

async function addTopup(companyId: string, credits: number, note: string, by: string, months: number = CREDIT_PACK.months) {
  const expiresAt = new Date();
  expiresAt.setMonth(expiresAt.getMonth() + Math.max(1, months || CREDIT_PACK.months));
  await addLot(companyId, { source: "pack", credits, expiresAt, note, by });
}

async function settleOrder(orderId: string, payment: RzpPayment): Promise<{ applied: boolean; status: string }> {
  await connectDB();
  const doc = await BillingPayment.findOne({ rzpOrderId: orderId }).lean<PaymentDoc | null>();
  if (!doc) return { applied: false, status: "unknown" };
  if (doc.status === "paid") return { applied: false, status: "paid" };
  let p = payment;
  if (p.status === "authorized") p = await rzp.capture(p.id, doc.amount, doc.currency || BILLING_CURRENCY).catch(() => p);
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
  if (doc.kind === "plan") {
    await activatePrepaid(doc);
    return { applied: true, status: "paid" };
  }
  const pack = doc.packId ? await CreditPack.findOne({ id: doc.packId }).select("months").lean<{ months?: number } | null>() : null;
  await addTopup(doc.companyId, doc.credits, `Purchased: ${doc.label} (${p.id})`, doc.by || "razorpay", pack?.months ?? CREDIT_PACK.months);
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
  const ctx = await pricingFor(companyId);
  if (paise(localPrice(plan.price, ctx)) < 100) throw new BillingError("This plan's price is too low to charge.");
  const live = await liveSubscription(companyId);
  if (live?.prepaid) return createPlanOrder(companyId, actor, plan, ctx);
  if (live) {
    if (live.planId === planId) throw new BillingError("You are already on this plan.", 409);
    return schedulePlanChange(live, plan, ctx);
  }
  const stale = await BillingSubscription.find({ companyId, mode: rzpKeys().mode, status: "created" }).lean<SubDoc[]>();
  for (const s of stale) {
    await rzp.cancelSubscription(s.rzpSubscriptionId, false).catch(() => null);
    await BillingSubscription.updateOne({ id: s.id }, { $set: { status: "cancelled", endedAt: new Date() } });
  }
  let rzpPlanId: string;
  try {
    rzpPlanId = await rzpPlanIdFor(plan, ctx);
  } catch (e) {
    if (e instanceof BillingError && e.status === 409 && /can't be paid in/.test(e.message)) return createPlanOrder(companyId, actor, plan, ctx);
    throw e;
  }
  const id = newBillingId("sub");
  const snapshot = snapshotOf(plan, ctx);
  const sub = await rzp.createSubscription(rzpPlanId, plan.interval === "yearly" ? 10 : 120, { companyId, planId: plan.id, billingId: id });
  await BillingSubscription.create({
    id, companyId, mode: rzpKeys().mode, planId: plan.id, plan: snapshot, rzpSubscriptionId: sub.id, status: sub.status || "created",
    shortUrl: sub.short_url || "", createdBy: actor,
  });
  return { subscriptionId: sub.id, label: `${plan.name} plan`, scheduled: false as const };
}

const tierKeyOf = (t?: string): TierKey => (PLAN_TIERS.some((x) => x.key === t) ? t as TierKey : "enterprise");

function snapshotOf(plan: PlanDoc, ctx: PriceCtx): PlanSnapshot {
  return { name: plan.name, interval: plan.interval, price: localPrice(plan.price, ctx), credits: plan.credits, seats: plan.seats, currency: ctx.currency, usdPrice: plan.price, tier: tierKeyOf(plan.tier) };
}

async function schedulePlanChange(live: SubDoc, plan: PlanDoc, ctx: PriceCtx) {
  if (live.status !== "active") throw new BillingError("Your current plan isn't active yet. Try again once its first payment has gone through.", 409);
  if (live.cancelAtEnd) throw new BillingError("Your current plan is set to cancel. Choose a new plan after it ends.", 409);
  const rzpPlanId = await rzpPlanIdFor(plan, ctx);
  await rzp.changePlan(live.rzpSubscriptionId, rzpPlanId).catch((e: unknown) => {
    if (e instanceof RazorpayError) throw new BillingError(`We couldn't switch your plan automatically (${e.message}). Cancel your current plan and choose the new one once it ends, or contact support.`, 409);
    throw e;
  });
  const snapshot = snapshotOf(plan, ctx);
  await BillingSubscription.updateOne({ id: live.id }, { $set: { pendingPlanId: plan.id, pendingRzpPlanId: rzpPlanId, pendingPlan: snapshot } });
  return { subscriptionId: live.rzpSubscriptionId, label: `${plan.name} plan`, scheduled: true as const, effectiveAt: live.currentEnd ? new Date(live.currentEnd).toISOString() : null };
}

export async function applyPlan(companyId: string, plan: PlanSnapshot) {
  if (plan.interval === "yearly") {
    await setBillingAllowance(companyId, 0);
    const expiresAt = new Date(Date.now() + 366 * 86_400_000);
    await addLot(companyId, { source: "annual", credits: plan.credits, expiresAt, note: `${plan.name} plan · annual credits`, by: "razorpay" });
  } else {
    await setBillingAllowance(companyId, plan.credits);
  }
  if (plan.seats > 0) await EnterpriseCompany.updateOne({ companyId }, { $set: { seats: plan.seats } });
  await setTier(companyId, tierKeyOf(plan.tier));
}

export async function dropPlan(companyId: string) {
  if (await BillingSubscription.exists({ companyId, mode: rzpKeys().mode, status: { $in: ["active", "authenticated", "pending"] } })) return;
  await setCalendarAllowance(companyId, 0);
  await CreditWallet.updateOne({ companyId }, { $set: { rolloverLeft: 0 }, $inc: { rev: 1 } });
  await setTier(companyId, "free");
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

async function recordCharge(given: SubDoc, payment: RzpPayment): Promise<boolean> {
  if (payment.status !== "captured") return false;
  let sub = given;
  if (sub.pendingRzpPlanId && sub.pendingPlan) {
    const remote = await rzp.subscription(sub.rzpSubscriptionId).catch(() => null);
    if (remote?.plan_id === sub.pendingRzpPlanId) {
      await BillingSubscription.updateOne({ id: sub.id }, { $set: { planId: sub.pendingPlanId, plan: sub.pendingPlan, pendingPlanId: "", pendingRzpPlanId: "", pendingPlan: null } });
      sub = { ...sub, planId: sub.pendingPlanId || sub.planId, plan: sub.pendingPlan, pendingPlanId: "", pendingRzpPlanId: "", pendingPlan: null };
    }
  }
  try {
    const before = await BillingPayment.findOneAndUpdate(
      { rzpPaymentId: payment.id },
      {
        $setOnInsert: {
          id: newBillingId("pay"), companyId: sub.companyId, mode: sub.mode, kind: "subscription", status: "paid", amount: payment.amount,
          currency: payment.currency || sub.plan?.currency || BILLING_CURRENCY, credits: sub.plan.credits, planId: sub.planId, label: `${sub.plan.name} plan · ${sub.plan.interval}`,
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
  if (sub.prepaid) {
    await BillingSubscription.updateOne({ id: sub.id }, { $set: { cancelAtEnd: true } });
    return { atEnd: true, endsAt: sub.currentEnd ? new Date(sub.currentEnd).toISOString() : null };
  }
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

export async function seedBillingProfile(companyId: string, seed: Partial<AddressDoc>) {
  await connectDB();
  const existing = await BillingProfile.findOne({ companyId }).lean<AddressDoc | null>();
  const fill: Record<string, string> = {};
  for (const k of ADDRESS_FIELDS) {
    const v = String(seed[k] ?? "").trim();
    if (v && !String(existing?.[k] ?? "").trim()) fill[k] = v.slice(0, 80);
  }
  if (existing && seed.country && existing.country === "India" && !existing.line1 && !existing.gstin) fill.country = seed.country;
  if (!Object.keys(fill).length) return;
  await BillingProfile.updateOne({ companyId }, { $set: fill, $setOnInsert: { companyId } }, { upsert: true });
}

export async function saveAddress(companyId: string, input: Record<string, unknown>) {
  await connectDB();
  const clean = Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, String(input[k] ?? "").trim().slice(0, k === "line1" || k === "line2" ? 160 : 80)])) as AddressDoc;
  clean.gstin = cleanGstin(clean.gstin);
  if (clean.country && !/^india$/i.test(clean.country)) clean.gstin = "";
  if (clean.gstin && !isGstin(clean.gstin)) throw new BillingError("That GSTIN doesn't look right. It should be 15 characters, like 29ABCDE1234F1Z5.");
  if (clean.gstin && !clean.state) clean.state = stateFromGstin(clean.gstin);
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
    seller: sellerFor(),
  };
}
