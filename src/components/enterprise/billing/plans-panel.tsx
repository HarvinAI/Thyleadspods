"use client";

import { useCallback, useEffect, useState } from "react";
import { money } from "@/lib/billing/currency";
import { AlertTriangle, ArrowLeft, Building2, Check, Coins, CreditCard, Loader2, Sparkles, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { useToast } from "@/components/enterprise/sdr/accounts/ui";
import { openCheckout } from "@/components/billing/razorpay-checkout";
import { CREDIT_RULES_TEXT, PLAN_TIERS, PREVIEW_COMPANIES, tierOfKey } from "@/lib/enterprise/pricing";

type Plan = { id: string; name: string; description: string; interval: "monthly" | "yearly"; price: number; usdPrice?: number; chargePrice?: number; credits: number; seats: number; features: string[]; highlight: boolean; tier?: string };
type Pack = { id: string; name: string; credits: number; price: number; chargePrice?: number; months?: number };
type Snap = { name: string; interval: string; price: number; credits: number; seats: number; currency?: string; usdPrice?: number; tier?: string };
type Sub = { id: string; planId: string; plan: Snap; status: string; cancelAtEnd: boolean; currentStart: string | null; currentEnd: string | null; pendingPlanId?: string; pendingPlan?: Snap | null; prepaid?: boolean };
type Lot = { id: string; source: string; credits: number; left: number; expiresAt: string };
type Summary = {
  configured: boolean; mode: "test" | "live"; keyId: string; seats: number; companyName: string; currency: string; chargeCurrency?: string; fx: { rate: number; at: string | null } | null; tier: string;
  wallet: { monthlyAllowance: number; allowanceLeft: number; rolloverLeft?: number; topupLeft: number; permanentLeft?: number; packsLeft?: number; lots?: Lot[]; freeReveals?: number; balance: number };
  subscription: Sub | null; plans: Plan[]; packs: Pack[]; payer: { name: string; email: string };
};

const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const nextReset = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };

const STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Active", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  authenticated: { label: "Activating", tone: "bg-sky-50 text-sky-700 border-sky-200" },
  pending: { label: "Payment due", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  halted: { label: "Payment failed", tone: "bg-rose-50 text-rose-700 border-rose-200" },
};

const ENTERPRISE = PLAN_TIERS.find((t) => t.key === "enterprise")!;

export default function PlansPanel({ onBack }: { onBack: () => void }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [interval, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [toast, say] = useToast();

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/billing?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (off) return;
        if (!r.ok) { setError(j.error || "Couldn't load plans. Refresh the page to try again."); return; }
        setError("");
        setData(j as Summary);
      })
      .catch(() => { if (!off) setError("Couldn't load plans. Refresh the page to try again."); });
    return () => { off = true; };
  }, [actor, tick]);

  const post = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    return { ok: !!r?.ok, reached: !!r, j: j as Record<string, unknown> };
  }, [actor]);

  async function buyPack(pack: Pack) {
    if (!data) return;
    setBusy(`pack:${pack.id}`);
    const o = await post({ action: "order", packId: pack.id });
    if (!o.ok) { setBusy(""); say(false, String(o.j.error || "Couldn't start the payment. Try again.")); return; }
    const res = await openCheckout({
      key: data.keyId, order_id: String(o.j.orderId), amount: Number(o.j.amount), currency: String(o.j.currency || "USD"),
      description: `${pack.credits.toLocaleString()} credits`, prefill: { name: data.payer.name, email: data.payer.email },
    }).catch((e: Error) => ({ status: "failed" as const, message: e.message }));
    if (res.status === "paid") {
      const v = await post({ action: "verify_order", orderId: res.response.razorpay_order_id, paymentId: res.response.razorpay_payment_id, signature: res.response.razorpay_signature });
      if (v.ok) say(true, `${pack.credits.toLocaleString()} credits added`);
      else if (!v.reached) say(true, "Payment received. Your credits will appear shortly.");
      else say(false, String(v.j.error || "We couldn't confirm the payment. If you were charged, your credits will be added shortly."));
    } else if (res.status === "failed") say(false, res.message);
    setBusy("");
    void load();
  }

  async function subscribe(plan: Plan) {
    if (!data) return;
    setBusy(`plan:${plan.id}`);
    const s = await post({ action: "subscribe", planId: plan.id });
    if (!s.ok) { setBusy(""); say(false, String(s.j.error || "Couldn't start the subscription. Try again.")); return; }
    if (s.j.scheduled) {
      setBusy("");
      say(true, `You'll move to ${plan.name}${s.j.effectiveAt ? ` on ${day(String(s.j.effectiveAt))}` : " on your next billing date"}.`);
      void load();
      return;
    }
    if (s.j.prepaid) {
      const term = plan.interval === "yearly" ? "1 year" : "1 month";
      const pay = await openCheckout({
        key: data.keyId, order_id: String(s.j.orderId), amount: Number(s.j.amount), currency: String(s.j.currency || "USD"),
        description: `${plan.name} plan · ${term}`, prefill: { name: data.payer.name, email: data.payer.email },
      }).catch((e: Error) => ({ status: "failed" as const, message: e.message }));
      if (pay.status === "paid") {
        const v = await post({ action: "verify_order", orderId: pay.response.razorpay_order_id, paymentId: pay.response.razorpay_payment_id, signature: pay.response.razorpay_signature });
        if (v.ok) say(true, `You're on the ${plan.name} plan for ${term}. We'll remind you before it ends.`);
        else if (!v.reached) say(true, "Payment received. Your plan will be active shortly.");
        else say(false, String(v.j.error || "We couldn't confirm the payment. If you were charged, your plan will start shortly."));
      } else if (pay.status === "failed") say(false, pay.message);
      setBusy("");
      void load();
      return;
    }
    const res = await openCheckout({
      key: data.keyId, subscription_id: String(s.j.subscriptionId),
      description: `${plan.name} plan · ${plan.interval === "yearly" ? "billed yearly" : "billed monthly"}`, prefill: { name: data.payer.name, email: data.payer.email },
    }).catch((e: Error) => ({ status: "failed" as const, message: e.message }));
    if (res.status === "paid") {
      const v = await post({ action: "verify_subscription", subscriptionId: res.response.razorpay_subscription_id, paymentId: res.response.razorpay_payment_id, signature: res.response.razorpay_signature });
      if (v.ok) say(true, `You're now on the ${plan.name} plan`);
      else if (!v.reached) say(true, "Payment received. Your plan will be active shortly.");
      else say(false, String(v.j.error || "We couldn't confirm the payment. If you were charged, your plan will start shortly."));
    } else if (res.status === "failed") say(false, res.message);
    setBusy("");
    void load();
  }

  async function cancel() {
    setBusy("cancel");
    const c = await post({ action: "cancel" });
    setBusy("");
    setConfirmCancel(false);
    if (!c.ok) { say(false, String(c.j.error || "Couldn't cancel your plan. Try again.")); return; }
    say(true, c.j.atEnd && c.j.endsAt ? `Your plan stays active until ${day(String(c.j.endsAt))}, then moves to Free.` : "Plan cancelled.");
    void load();
  }

  const talkToSales = () => window.dispatchEvent(new Event("harvin:support"));

  if (error) return <p className="py-8 text-[14px] text-slate-600">{error}</p>;
  if (!data) return <div className="py-16 grid place-items-center"><Loader2 size={22} className="animate-spin text-slate-400" /></div>;

  const sub = data.subscription;
  const st = sub ? STATUS[sub.status] || { label: sub.status, tone: "bg-slate-50 text-slate-600 border-slate-200" } : null;
  const canPay = data.configured;
  const cur = "USD";
  const inr = data.chargeCurrency === "INR";
  const tier = tierOfKey(data.tier);
  const free = tier.key === "free";
  const w = data.wallet;
  const lots = w.lots || [];
  const plans = data.plans.filter((p) => p.interval === interval && p.tier);
  const monthlyOf = (p: Plan) => (p.interval === "yearly" ? p.price / 12 : p.price);
  const creditsLine = (p: Plan) => (p.interval === "yearly" ? `${p.credits.toLocaleString()} credits / year, all up front` : `${p.credits.toLocaleString()} credits / month`);
  const hasYearly = data.plans.some((p) => p.interval === "yearly");

  return (
    <div className="pb-6">
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft size={15} />Account &amp; billing</button>
      <div className="mb-5">
        <h3 className="text-[24px] font-bold text-slate-900">Plans and credits</h3>
        <p className="text-[14px] text-slate-500 mt-1">Every paid plan includes unlimited seats. You only pay for the data Harvin finds{data.companyName ? `, for ${data.companyName}` : ""}.</p>
      </div>

      {!canPay && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13.5px] text-amber-800">
          <AlertTriangle size={17} className="shrink-0 mt-0.5" />
          <p>Online payments aren&apos;t enabled for this workspace yet. Open a billing request from the help menu and our team will set up your plan.</p>
        </div>
      )}
      {canPay && data.mode === "test" && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-600">
          <Sparkles size={16} className="shrink-0 mt-0.5" />
          <p>Test mode is on, so you won&apos;t be charged. Use test card 4111 1111 1111 1111 with any future expiry date and any CVV.</p>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5"><CreditCard size={13} /> Current plan</p>
          <p className="mt-2 text-[22px] font-semibold text-slate-900">{sub ? sub.plan.name : tier.name}</p>
          {sub ? (
            <>
              <p className="text-[13.5px] text-slate-500">{sub.plan.usdPrice != null ? money(sub.plan.usdPrice, "USD") : money(sub.plan.price, sub.plan.currency || "USD")} / {sub.plan.interval === "yearly" ? "year" : "month"}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {st && <span className={cx("inline-flex h-6 items-center rounded-full border px-2.5 text-[11.5px] font-semibold", st.tone)}>{sub.cancelAtEnd ? "Cancels at period end" : st.label}</span>}
                {sub.currentEnd && <span className="text-[12.5px] text-slate-500">{sub.cancelAtEnd || sub.prepaid ? "Ends" : "Renews"} {day(sub.currentEnd)}</span>}
              </div>
              {sub.prepaid && !sub.cancelAtEnd && <p className="mt-2 text-[12.5px] text-slate-600">Paid up front. This plan doesn&apos;t renew automatically, so renew it here before it ends. We&apos;ll remind you {day(sub.currentEnd) ? "3 days before" : "before it ends"}.</p>}
              {sub.pendingPlan && <p className="mt-2 text-[12.5px] font-medium text-[var(--primary)]">Moves to {sub.pendingPlan.name} ({sub.pendingPlan.interval === "yearly" ? "annual" : "monthly"}) on {day(sub.currentEnd) || "your next billing date"}.</p>}
              {!sub.cancelAtEnd && (
                confirmCancel ? (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[12.5px] text-slate-700">{sub.prepaid ? "You won't receive renewal reminders. Your plan stays active until its end date, then moves to Free." : sub.status === "active" ? "Your plan stays active until the end of this billing period, then moves to Free." : "Your plan will be cancelled immediately."}</p>
                    <div className="mt-2 flex gap-2">
                      <button type="button" disabled={busy === "cancel"} onClick={() => void cancel()} className="h-8 px-3 rounded-lg bg-[var(--primary)] text-white text-[12.5px] font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">{busy === "cancel" && <Loader2 size={13} className="animate-spin" />}Cancel plan</button>
                      <button type="button" onClick={() => setConfirmCancel(false)} className="h-8 px-3 rounded-lg border border-slate-300 text-[12.5px] font-semibold text-slate-700">Keep plan</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setConfirmCancel(true)} className="mt-4 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800 underline underline-offset-2">Cancel plan</button>
                )
              )}
            </>
          ) : (
            <p className="text-[13.5px] text-slate-500">{free ? `Discovery previews of ${PREVIEW_COMPANIES} companies per search${w.freeReveals ? ` and ${w.freeReveals} free contact reveals left` : ""}. Choose a plan below to unlock full access.` : "Managed by the Harvin team."}</p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5"><Coins size={13} /> Credits</p>
          <p className="mt-2 text-[22px] font-semibold text-slate-900 tabular-nums">{w.balance.toLocaleString()} <span className="text-[14px] font-medium text-slate-500">available</span></p>
          <div className="mt-3 space-y-1 text-[12.5px] text-slate-500 tabular-nums">
            {w.monthlyAllowance > 0 && <p>{w.allowanceLeft.toLocaleString()} of {w.monthlyAllowance.toLocaleString()} this month{sub ? "" : ` · resets ${nextReset()}`}</p>}
            {!!w.rolloverLeft && <p>{w.rolloverLeft.toLocaleString()} rolled over from last month, used first</p>}
            {lots.map((l) => <p key={l.id}>{l.left.toLocaleString()} {l.source === "annual" ? "annual plan" : "pack"} credits · expires {day(l.expiresAt)}</p>)}
            {!!w.permanentLeft && <p>{w.permanentLeft.toLocaleString()} {free ? "free plan" : "bonus"} credits, never expire</p>}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5"><Users size={13} /> Seats</p>
          <p className="mt-2 text-[22px] font-semibold text-slate-900 tabular-nums">{tier.seats === null ? "Unlimited" : tier.seats.toLocaleString()}</p>
          <p className="text-[13px] text-slate-500">{tier.seats === null ? "Invite your whole team. Credits are shared across the workspace." : "Upgrade to any paid plan for unlimited seats."}</p>
        </section>
      </div>

      <div className="mt-9 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-slate-900">Plans</h2>
          <p className="text-[13.5px] text-slate-500">Monthly credits roll over for one month. Changes apply from your next billing date.</p>
          {inr && data.fx && <p className="mt-1 text-[12.5px] text-slate-500">Prices are in US dollars. You pay in Indian rupees at today&apos;s rate (US$1 = {money(data.fx.rate, "INR", true)}), and your invoice is issued in INR.</p>}
        </div>
        {hasYearly && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(["monthly", "yearly"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setPeriod(k)}
                className={cx("h-8 px-3.5 rounded-md text-[13px] font-semibold", interval === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
                {k === "monthly" ? "Monthly" : <>Annual <span className="text-[11.5px] font-medium text-[var(--primary)]">Save about 20%</span></>}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((p) => {
          const current = sub?.planId === p.id;
          const pending = sub?.pendingPlanId === p.id;
          const switching = !!sub && !current;
          const renew = current && !!sub?.prepaid;
          const blocked = switching && !sub!.prepaid && (sub!.status !== "active" || sub!.cancelAtEnd || !!sub!.pendingPlanId);
          return (
            <section key={p.id} className={cx("relative flex flex-col rounded-2xl border bg-white p-6 transition-colors",
              current ? "border-emerald-400" : p.highlight ? "border-[var(--primary)] ring-1 ring-[var(--primary)]" : "border-slate-200 hover:border-slate-300")}>
              {p.highlight && !current && <span className="absolute -top-3 left-6 rounded-full bg-[var(--primary)] px-3 py-1 text-[11px] font-semibold text-white">Most popular</span>}
              {current && <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white"><Check size={12} />Your plan</span>}
              <p className="text-[15px] font-semibold text-slate-900">{p.name}</p>
              {p.description && <p className="mt-1 text-[13px] leading-snug text-slate-500">{p.description}</p>}
              <p className="mt-4 flex items-baseline gap-1 tabular-nums">
                <span className="text-[34px] font-bold leading-none tracking-tight text-slate-900">{money(Math.round(monthlyOf(p) * 100) / 100, cur)}</span>
                <span className="text-[13.5px] font-medium text-slate-500">/ month</span>
              </p>
              <p className="mt-1 text-[12.5px] text-slate-500 tabular-nums">{p.interval === "yearly" ? `${money(p.price, cur)} billed yearly` : "billed monthly"}{inr && p.chargePrice ? ` · ${money(p.chargePrice, "INR")} at checkout` : ""}</p>
              <p className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-lg bg-[var(--primary-light)] px-2.5 py-1 text-[13px] font-semibold text-[var(--primary)] tabular-nums">
                <Coins size={14} />{creditsLine(p)}
              </p>
              <ul className="mt-5 flex-1 space-y-2.5 border-t border-slate-100 pt-5 text-[13.5px] text-slate-700">
                {p.features.map((f) => <li key={f} className="flex gap-2.5"><Check size={15} className="mt-0.5 shrink-0 text-[var(--primary)]" />{f}</li>)}
              </ul>
              <button type="button" disabled={!canPay || (current && !renew) || pending || blocked || !!busy} onClick={() => void subscribe(p)}
                title={blocked ? "You can switch plans once your current plan is active and no other change is scheduled." : undefined}
                className={cx("mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-xl text-[14px] font-semibold transition disabled:cursor-not-allowed",
                  renew ? "bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-40"
                  : current || pending ? "border border-emerald-300 bg-emerald-50 text-emerald-700"
                    : p.highlight ? "bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-40"
                      : "border border-slate-300 text-slate-900 hover:border-[var(--primary)] hover:text-[var(--primary)] disabled:opacity-40 disabled:hover:border-slate-300 disabled:hover:text-slate-900")}>
                {busy === `plan:${p.id}` && <Loader2 size={14} className="animate-spin" />}
                {renew ? `Renew for ${p.interval === "yearly" ? "another year" : "another month"}` : current ? "Current plan" : pending ? `Starts ${day(sub?.currentEnd) || "next billing date"}` : switching ? `Switch to ${p.name}` : `Choose ${p.name}`}
              </button>
            </section>
          );
        })}
        <section className="relative flex flex-col rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-[15px] font-semibold text-slate-900 flex items-center gap-2"><Building2 size={16} className="text-slate-500" />{ENTERPRISE.name}</p>
          <p className="mt-1 text-[13px] leading-snug text-slate-500">{ENTERPRISE.blurb}</p>
          <p className="mt-4 text-[28px] font-bold leading-none tracking-tight text-slate-900">Custom</p>
          <p className="mt-1 text-[12.5px] text-slate-500">Annual agreement, priced for your team</p>
          <ul className="mt-5 flex-1 space-y-2.5 border-t border-slate-100 pt-5 text-[13.5px] text-slate-700">
            {ENTERPRISE.inclusions.map((f) => <li key={f} className="flex gap-2.5"><Check size={15} className="mt-0.5 shrink-0 text-[var(--primary)]" />{f}</li>)}
          </ul>
          <button type="button" onClick={talkToSales}
            className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 text-[14px] font-semibold text-slate-900 transition hover:border-[var(--primary)] hover:text-[var(--primary)]">
            {tier.key === "enterprise" && !sub ? "Contact your account team" : "Talk to sales"}
          </button>
        </section>
      </div>

      <div className="mt-12">
        <h2 className="text-[18px] font-semibold text-slate-900">Buy credits</h2>
        <p className="text-[13.5px] text-slate-500">Add a credit pack any time on a paid plan. Packs last 12 months and are used after your monthly credits.</p>
      </div>
      {free ? (
        <p className="mt-4 rounded-xl border border-dashed border-slate-300 px-5 py-6 text-center text-[13.5px] text-slate-500">Credit packs are available on paid plans. Choose Starter or Growth above, then top up any time.</p>
      ) : data.packs.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-slate-300 px-5 py-8 text-center text-[13.5px] text-slate-500">No credit packs are available right now.</p>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.packs.map((p) => {
            const per = (x: Pack) => x.price / Math.max(1, x.credits);
            const base = data.packs.reduce((m, x) => Math.max(m, per(x)), 0);
            const save = base ? Math.round((1 - per(p) / base) * 100) : 0;
            const best = data.packs.length > 1 && p.id === data.packs.reduce((a, x) => (per(x) < per(a) ? x : a)).id;
            return (
              <section key={p.id} className={cx("relative flex flex-col rounded-2xl border bg-white p-5 transition-colors hover:border-[var(--primary)]", best ? "border-[var(--primary)] ring-1 ring-[var(--primary)]" : "border-slate-200")}>
                {best && <span className="absolute -top-2.5 left-5 rounded-full bg-[var(--primary)] px-2.5 py-0.5 text-[11px] font-semibold text-white">Best value</span>}
                <div className="flex items-center justify-between gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--primary-light)] text-[var(--primary)]"><Coins size={17} /></span>
                  {save > 0 && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11.5px] font-semibold text-emerald-700">Save {save}%</span>}
                </div>
                <p className="mt-4 text-[26px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">{p.credits.toLocaleString()}</p>
                <p className="mt-1 text-[13px] text-slate-500">credits · last {p.months || 12} months</p>
                <p className="mt-3 text-[12.5px] text-slate-500 tabular-nums">{money(per(p) * 1000, cur)} per 1,000 credits</p>
                {inr && p.chargePrice ? <p className="mt-0.5 text-[12px] text-slate-400 tabular-nums">{money(p.chargePrice, "INR")} at checkout</p> : null}
                <span className="min-h-5 flex-1" />
                <button type="button" disabled={!canPay || !!busy} onClick={() => void buyPack(p)}
                  className={cx("inline-flex h-10 items-center justify-center gap-2 rounded-xl border text-[13.5px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40", best ? "border-[var(--primary)] bg-[var(--primary)] text-white hover:opacity-90" : "border-slate-300 text-slate-900 hover:border-[var(--primary)] hover:bg-[var(--primary)] hover:text-white disabled:hover:border-slate-300 disabled:hover:bg-transparent disabled:hover:text-slate-900")}>
                  {busy === `pack:${p.id}` && <Loader2 size={14} className="animate-spin" />}Buy · {money(p.price, cur)}
                </button>
              </section>
            );
          })}
        </div>
      )}

      <div className="mt-12 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-[15px] font-semibold text-slate-900">How credits work</h2>
        <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-slate-600">
          {CREDIT_RULES_TEXT.map((t) => <li key={t} className="flex gap-2.5"><Check size={14} className="mt-1 shrink-0 text-[var(--primary)]" />{t}</li>)}
        </ul>
      </div>

      {toast}
    </div>
  );
}
