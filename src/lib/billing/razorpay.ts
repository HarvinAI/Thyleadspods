import crypto from "crypto";
import { BILLING_CURRENCY } from "@/lib/billing/currency";

const BASE = "https://api.razorpay.com/v1";

export type RzpMode = "test" | "live";

export function rzpKeys() {
  const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
  const mode: RzpMode = keyId.startsWith("rzp_live_") ? "live" : "test";
  return { keyId, keySecret, webhookSecret, mode, configured: !!(keyId && keySecret) };
}

export class RazorpayError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const { keyId, keySecret, configured } = rzpKeys();
  if (!configured) throw new RazorpayError("Payments are not set up yet.", 503, "not_configured");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
      cache: "no-store",
    });
    const j = await r.json().catch(() => ({})) as { error?: { description?: string; code?: string } };
    if (!r.ok) throw new RazorpayError(j.error?.description || `Payment provider error (${r.status})`, r.status, j.error?.code || "");
    return j as T;
  } catch (e) {
    if (e instanceof RazorpayError) throw e;
    throw new RazorpayError(ctrl.signal.aborted ? "Payment provider timed out" : "Could not reach the payment provider", 502);
  } finally {
    clearTimeout(timer);
  }
}

export type RzpOrder = { id: string; amount: number; currency: string; status: string; receipt?: string };
export type RzpPayment = {
  id: string; order_id?: string; amount: number; currency: string; status: string; method?: string; captured?: boolean; error_description?: string; subscription_id?: string;
  card?: { last4?: string; network?: string; type?: string; issuer?: string } | null; vpa?: string | null; bank?: string | null; wallet?: string | null;
};
export type RzpSubscription = { id: string; plan_id: string; status: string; current_start?: number | null; current_end?: number | null; short_url?: string; notes?: Record<string, string> };
export type RzpPlan = { id: string };

export const rzp = {
  createOrder: (amount: number, receipt: string, notes: Record<string, string>, currency: string = BILLING_CURRENCY) =>
    call<RzpOrder>("POST", "/orders", { amount, currency, receipt: receipt.slice(0, 40), notes }),
  payment: (id: string) => call<RzpPayment>("GET", `/payments/${encodeURIComponent(id)}?expand[]=card`),
  capture: (id: string, amount: number, currency: string = BILLING_CURRENCY) => call<RzpPayment>("POST", `/payments/${encodeURIComponent(id)}/capture`, { amount, currency }),
  createPlan: (period: "monthly" | "yearly", name: string, amount: number, description: string, currency: string = BILLING_CURRENCY) =>
    call<RzpPlan>("POST", "/plans", { period, interval: 1, item: { name: name.slice(0, 80), amount, currency, description: description.slice(0, 200) } }),
  createSubscription: (planId: string, totalCount: number, notes: Record<string, string>) =>
    call<RzpSubscription>("POST", "/subscriptions", { plan_id: planId, total_count: totalCount, quantity: 1, customer_notify: 1, notes }),
  subscription: (id: string) => call<RzpSubscription>("GET", `/subscriptions/${encodeURIComponent(id)}`),
  changePlan: (id: string, planId: string) =>
    call<RzpSubscription>("PATCH", `/subscriptions/${encodeURIComponent(id)}`, { plan_id: planId, schedule_change_at: "cycle_end", customer_notify: 1 }),
  cancelSubscription: (id: string, atCycleEnd: boolean) =>
    call<RzpSubscription>("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 }),
};

function hmac(secret: string, data: string) {
  return crypto.createHmac("sha256", secret).update(data).digest("hex");
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a || "");
  const y = Buffer.from(b || "");
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

export function validOrderSignature(orderId: string, paymentId: string, signature: string) {
  const { keySecret } = rzpKeys();
  return !!keySecret && safeEqual(hmac(keySecret, `${orderId}|${paymentId}`), signature);
}

export function validSubscriptionSignature(paymentId: string, subscriptionId: string, signature: string) {
  const { keySecret } = rzpKeys();
  return !!keySecret && safeEqual(hmac(keySecret, `${paymentId}|${subscriptionId}`), signature);
}

export function validWebhookSignature(rawBody: string, signature: string) {
  const { webhookSecret } = rzpKeys();
  return !!webhookSecret && safeEqual(hmac(webhookSecret, rawBody), signature);
}
