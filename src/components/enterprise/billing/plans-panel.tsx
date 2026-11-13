"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { money } from "@/lib/billing/currency";
import { AlertTriangle, ArrowLeft, Check, Coins, CreditCard, Loader2, Sparkles, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { useToast } from "@/components/enterprise/sdr/accounts/ui";
import { openCheckout } from "@/components/billing/razorpay-checkout";

type Plan = { id: string; name: string; description: string; interval: "monthly" | "yearly"; price: number; credits: number; seats: number; features: string[]; highlight: boolean };
type Pack = { id: string; name: string; credits: number; price: number };
type Sub = { id: string; planId: string; plan: { name: string; interval: string; price: number; credits: number; seats: number }; status: string; cancelAtEnd: boolean; currentStart: string | null; currentEnd: string | null };
type Payment = { id: string; kind: string; status: string; amount: number; currency: string; credits: number; label: string; method: string; paymentId: string; error: string; at: string; mode: string };
type Summary = {
  configured: boolean; mode: "test" | "live"; keyId: string; seats: number; companyName: string;
  wallet: { monthlyAllowance: number; allowanceLeft: number; topupLeft: number; balance: number };
  subscription: Sub | null; payments: Payment[]; plans: Plan[]; packs: Pack[]; payer: { name: string; email: string };
};

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const nextReset = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };

const STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Active", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  authenticated: { label: "Starting", tone: "bg-sky-50 text-sky-700 border-sky-200" },
  pending: { label: "Payment due", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  halted: { label: "Payment failed", tone: "bg-rose-50 text-rose-700 border-rose-200" },
};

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
        if (!r.ok) { setError(j.error || "Could not load billing."); return; }
        setError("");
        setData(j as Summary);
      })
      .catch(() => { if (!off) setError("Could not load billing."); });
    return () => { off = true; };
  }, [actor, tick]);

  const post = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    return { ok: !!r?.ok, reached: !!r, j: j as Record<string, unknown> };
  }, [actor]);

  const intervals = useMemo(() => Array.from(new Set((data?.plans || []).map((p) => p.interval))), [data]);
  const shownInterval = intervals.includes(interval) ? interval : intervals[0] || "monthly";
  const plans = (data?.plans || []).filter((p) => p.interval === shownInterval);

  async function buyPack(pack: Pack) {
    if (!data) return;
    setBusy(`pack:${pack.id}`);
    const o = await post({ action: "order", packId: pack.id });
    if (!o.ok) { setBusy(""); say(false, String(o.j.error || "Could not start the payment.")); return; }
    const res = await openCheckout({
      key: data.keyId, order_id: String(o.j.orderId), amount: Number(o.j.amount), currency: String(o.j.currency || "USD"),
      description: `${pack.credits.toLocaleString()} credits`, prefill: { name: data.payer.name, email: data.payer.email },
    }).catch((e: Error) => ({ status: "failed" as const, message: e.message }));
    if (res.status === "paid") {
      const v = await post({ action: "verify_order", orderId: res.response.razorpay_order_id, paymentId: res.response.razorpay_payment_id, signature: res.response.razorpay_signature });
      if (v.ok) say(true, `${pack.credits.toLocaleString()} credits added`);
      else if (!v.reached) say(true, "Payment received. Your credits will appear in a minute.");
      else say(false, String(v.j.error || "We couldn't confirm the payment. If you were charged, your credits will be added shortly."));
    } else if (res.status === "failed") say(false, res.message);
    setBusy("");
    void load();
  }

  async function subscribe(plan: Plan) {
    if (!data) return;
    setBusy(`plan:${plan.id}`);
    const s = await post({ action: "subscribe", planId: plan.id });
    if (!s.ok) { setBusy(""); say(false, String(s.j.error || "Could not start the subscription.")); return; }
    const res = await openCheckout({
      key: data.keyId, subscription_id: String(s.j.subscriptionId),
      description: `${plan.name} plan · ${plan.interval === "yearly" ? "billed yearly" : "billed monthly"}`, prefill: { name: data.payer.name, email: data.payer.email },
    }).catch((e: Error) => ({ status: "failed" as const, message: e.message }));
    if (res.status === "paid") {
      const v = await post({ action: "verify_subscription", subscriptionId: res.response.razorpay_subscription_id, paymentId: res.response.razorpay_payment_id, signature: res.response.razorpay_signature });
      if (v.ok) say(true, `You're on the ${plan.name} plan`);
      else if (!v.reached) say(true, "Payment received. Your plan will be active in a minute.");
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
    if (!c.ok) { say(false, String(c.j.error || "Could not cancel.")); return; }
    say(true, c.j.atEnd && c.j.endsAt ? `Your plan stays active until ${day(String(c.j.endsAt))}` : "Plan cancelled");
    void load();
  }

  if (error) return <p className="py-8 text-[14px] text-slate-600">{error}</p>;
  if (!data) return <div className="py-16 grid place-items-center"><Loader2 size={22} className="animate-spin text-slate-400" /></div>;

  const sub = data.subscription;
  const st = sub ? STATUS[sub.status] || { label: sub.status, tone: "bg-slate-50 text-slate-600 border-slate-200" } : null;
  const canPay = data.configured;
  const rates = new Set(data.packs.map((p) => (p.credits ? Math.round((p.price / p.credits) * 10000) : 0)));
  const flatRate = rates.size === 1 && data.packs[0]?.credits ? Math.round((data.packs[0].price / data.packs[0].credits) * 100) / 100 : 0;

  return (
    <div className="pb-6">
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft size={15} />Account &amp; Billing</button>
      <div className="mb-5">
        <h3 className="text-[24px] font-bold text-slate-900">Plans &amp; Credits</h3>
        <p className="text-[14px] text-slate-500 mt-1">Choose a plan or buy extra credits{data.companyName ? ` for ${data.companyName}` : ""}.</p>
      </div>

      {!canPay && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13.5px] text-amber-800">
          <AlertTriangle size={17} className="shrink-0 mt-0.5" />
          <p>Online payments aren&apos;t switched on yet. Raise a billing ticket from the help widget and our team will set up your plan.</p>
        </div>
      )}
      {canPay && data.mode === "test" && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-600">
          <Sparkles size={16} className="shrink-0 mt-0.5" />
          <p>Test mode: no real money is charged. Use a test card such as 4111 1111 1111 1111, any future expiry and any CVV.</p>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5"><CreditCard size={13} /> Current plan</p>
          <p className="mt-2 text-[22px] font-semibold text-slate-900">{sub ? sub.plan.name : "Free"}</p>
          {sub ? (
            <>
              <p className="text-[13.5px] text-slate-500">{money(sub.plan.price)} / {sub.plan.interval === "yearly" ? "year" : "month"}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {st && <span className={cx("inline-flex h-6 items-center rounded-full border px-2.5 text-[11.5px] font-semibold", st.tone)}>{sub.cancelAtEnd ? "Cancels at period end" : st.label}</span>}
                {sub.currentEnd && <span className="text-[12.5px] text-slate-500">{sub.cancelAtEnd ? "Ends" : "Renews"} {day(sub.currentEnd)}</span>}
              </div>
              {!sub.cancelAtEnd && (
                confirmCancel ? (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[12.5px] text-slate-700">{sub.status === "active" ? "Your plan stays active until the end of this billing period, then moves to Free." : "This cancels the plan now."}</p>
                    <div className="mt-2 flex gap-2">
                      <button type="button" disabled={busy === "cancel"} onClick={() => void cancel()} className="h-8 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">{busy === "cancel" && <Loader2 size={13} className="animate-spin" />}Cancel plan</button>
                      <button type="button" onClick={() => setConfirmCancel(false)} className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700">Keep plan</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setConfirmCancel(true)} className="mt-4 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800 underline underline-offset-2">Cancel plan</button>
                )
              )}
            </>
          ) : (
            <p className="text-[13.5px] text-slate-500">{data.wallet.monthlyAllowance.toLocaleString()} credits every month. Pick a plan below for more.</p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5"><Coins size={13} /> Credits</p>
          <p className="mt-2 text-[22px] font-semibold text-slate-900 tabular-nums">{data.wallet.balance.toLocaleString()} <span className="text-[14px] font-medium text-slate-500">available</span></p>
          <div className="mt-3 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-slate-900" style={{ width: `${data.wallet.monthlyAllowance ? Math.min(100, (data.wallet.allowanceLeft / data.wallet.monthlyAllowance) * 100) : 0}%` }} />
          </div>
          <p className="mt-2 text-[12.5px] text-slate-500 tabular-nums">{data.wallet.allowanceLeft.toLocaleString()} of {data.wallet.monthlyAllowance.toLocaleString()} monthly credits left · resets {nextReset()}</p>
          <p className="text-[12.5px] text-slate-500 tabular-nums">{data.wallet.topupLeft.toLocaleString()} purchased credits (never expire)</p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5"><Users size={13} /> Seats</p>
          <p className="mt-2 text-[22px] font-semibold text-slate-900 tabular-nums">{data.seats.toLocaleString()}</p>
          <p className="text-[13px] text-slate-500">Team members your workspace can have.</p>
        </section>
      </div>

      <div className="mt-9 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-slate-900">Plans</h2>
          <p className="text-[13.5px] text-slate-500">Monthly credits reset on the 1st. Cancel any time.</p>
        </div>
        {intervals.length > 1 && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(["monthly", "yearly"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setPeriod(k)}
                className={cx("h-8 px-3.5 rounded-md text-[13px] font-semibold", shownInterval === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>{k === "monthly" ? "Monthly" : "Yearly"}</button>
            ))}
          </div>
        )}
      </div>
      {plans.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-slate-300 px-5 py-8 text-center text-[13.5px] text-slate-500">No plans are available yet. Raise a billing ticket from the help widget to talk to our team.</p>
      ) : (
        <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => {
            const current = sub?.planId === p.id;
            const blocked = !!sub && !current;
            const features = p.features.filter((f) => !/credits?\s+(every|per|a)\s+month|email sends/i.test(f));
            return (
              <section key={p.id} className={cx("relative flex flex-col rounded-2xl border bg-white p-6 transition-colors",
                current ? "border-emerald-400" : p.highlight ? "border-[var(--primary)] ring-1 ring-[var(--primary)]" : "border-slate-200 hover:border-slate-300")}>
                {p.highlight && !current && <span className="absolute -top-3 left-6 rounded-full bg-[var(--primary)] px-3 py-1 text-[11px] font-semibold text-white">Most popular</span>}
                {current && <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white"><Check size={12} />Your plan</span>}
                <p className="text-[15px] font-semibold text-slate-900">{p.name}</p>
                {p.description && <p className="mt-1 text-[13px] leading-snug text-slate-500">{p.description}</p>}
                <p className="mt-4 flex items-baseline gap-1 tabular-nums">
                  <span className="text-[34px] font-bold leading-none tracking-tight text-slate-900">{money(p.price)}</span>
                  <span className="text-[13.5px] font-medium text-slate-500">/ {p.interval === "yearly" ? "year" : "month"}</span>
                </p>
                <p className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-lg bg-[var(--primary-light)] px-2.5 py-1 text-[13px] font-semibold text-[var(--primary)] tabular-nums">
                  <Coins size={14} />{p.credits.toLocaleString()} credits / month
                </p>
                <ul className="mt-5 flex-1 space-y-2.5 border-t border-slate-100 pt-5 text-[13.5px] text-slate-700">
                  {p.seats > 0 && <li className="flex gap-2.5"><Check size={15} className="mt-0.5 shrink-0 text-[var(--primary)]" />{p.seats.toLocaleString()} seats</li>}
                  {features.map((f) => <li key={f} className="flex gap-2.5"><Check size={15} className="mt-0.5 shrink-0 text-[var(--primary)]" />{f}</li>)}
                  {p.seats <= 0 && features.length === 0 && <li className="flex gap-2.5"><Check size={15} className="mt-0.5 shrink-0 text-[var(--primary)]" />Unused monthly credits reset on the 1st</li>}
                </ul>
                <button type="button" disabled={!canPay || current || blocked || !!busy} onClick={() => void subscribe(p)}
                  title={blocked ? "Cancel your current plan to switch" : undefined}
                  className={cx("mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-xl text-[14px] font-semibold transition disabled:cursor-not-allowed",
                    current ? "border border-emerald-300 bg-emerald-50 text-emerald-700"
                      : p.highlight ? "bg-[var(--primary)] text-white hover:opacity-90 disabled:opacity-40"
                        : "border border-slate-300 text-slate-900 hover:border-[var(--primary)] hover:text-[var(--primary)] disabled:opacity-40 disabled:hover:border-slate-300 disabled:hover:text-slate-900")}>
                  {busy === `plan:${p.id}` && <Loader2 size={14} className="animate-spin" />}
                  {current ? "Current plan" : `Choose ${p.name}`}
                </button>
              </section>
            );
          })}
        </div>
      )}
      {sub && plans.some((p) => p.id !== sub.planId) && <p className="mt-3 text-[12.5px] text-slate-500">To switch plans, cancel your current plan first. You keep it until the end of the period.</p>}

      <div className="mt-12">
        <h2 className="text-[18px] font-semibold text-slate-900">Buy credits</h2>
        <p className="text-[13.5px] text-slate-500">One-time top-ups{flatRate ? ` at ${money(flatRate)} per credit` : ""}. Purchased credits never expire and are used after your monthly credits.</p>
      </div>
      {data.packs.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-slate-300 px-5 py-8 text-center text-[13.5px] text-slate-500">No credit packs are available yet.</p>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.packs.map((p) => (
            <section key={p.id} className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 transition-colors hover:border-[var(--primary)]">
              <div className="flex items-center justify-between gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--primary-light)] text-[var(--primary)]"><Coins size={17} /></span>
                {p.name && !/^[\d,.\s]+credits?$/i.test(p.name.trim()) && <span className="truncate text-[12px] font-semibold text-slate-500">{p.name}</span>}
              </div>
              <p className="mt-4 text-[26px] font-bold leading-none tracking-tight text-slate-900 tabular-nums">{p.credits.toLocaleString()}</p>
              <p className="mt-1 text-[13px] text-slate-500">credits{flatRate ? "" : ` · ${money(Math.round((p.price / p.credits) * 100) / 100)} per credit`}</p>
              <button type="button" disabled={!canPay || !!busy} onClick={() => void buyPack(p)}
                className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-300 text-[13.5px] font-semibold text-slate-900 transition hover:border-[var(--primary)] hover:bg-[var(--primary)] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-300 disabled:hover:bg-transparent disabled:hover:text-slate-900">
                {busy === `pack:${p.id}` && <Loader2 size={14} className="animate-spin" />}Buy · {money(p.price)}
              </button>
            </section>
          ))}
        </div>
      )}

      {toast}
    </div>
  );
}
