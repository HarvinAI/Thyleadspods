"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";

type Plan = { id: string; name: string; description: string; interval: "monthly" | "yearly"; price: number; credits: number; seats: number; features: string[]; highlight: boolean; active: boolean; sort: number };
type Pack = { id: string; name: string; credits: number; price: number; active: boolean; sort: number };
type Payment = { id: string; kind: string; status: string; amount: number; credits: number; label: string; method: string; paymentId: string; error: string; at: string; company: string; mode: string; by: string };
type Sub = { id: string; company: string; plan: { name: string; interval: string; price: number }; status: string; cancelAtEnd: boolean; currentEnd: string | null; mode: string };
type Data = { config: { configured: boolean; mode: string; webhook: boolean; webhookUrl: string }; plans: Plan[]; packs: Pack[]; payments: Payment[]; subscriptions: Sub[] };
type Tab = "plans" | "packs" | "payments" | "subscriptions" | "setup";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const input = "h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] text-slate-800 focus:outline-none focus:border-slate-500";
const EMPTY_PLAN = { name: "", description: "", interval: "monthly" as const, price: "", credits: "", seats: "", features: "", highlight: false, active: true, sort: "0" };
const EMPTY_PACK = { name: "", credits: "", price: "", active: true, sort: "0" };
const EVENTS = ["payment.captured", "payment.failed", "order.paid", "subscription.authenticated", "subscription.activated", "subscription.charged", "subscription.pending", "subscription.halted", "subscription.cancelled", "subscription.completed"];

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="text-[12px] font-semibold text-slate-600">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-[11.5px] text-slate-400">{hint}</span>}
    </label>
  );
}

export default function BillingAdmin() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("plans");
  const [plan, setPlan] = useState<{ id: string; v: typeof EMPTY_PLAN } | null>(null);
  const [pack, setPack] = useState<{ id: string; v: typeof EMPTY_PACK } | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/admin/billing?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (off) return;
        if (!r.ok) { setError(j.error || "Could not load billing."); return; }
        setError("");
        setData(j as Data);
      })
      .catch(() => { if (!off) setError("Could not load billing."); });
    return () => { off = true; };
  }, [actor, tick]);

  async function post(body: Record<string, unknown>, key: string) {
    setBusy(key); setMsg(null);
    const r = await fetch("/api/admin/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    if (!r?.ok) { setMsg({ ok: false, text: j.error || "Could not save." }); return false; }
    if (j.archived) setMsg({ ok: true, text: "Already bought by a customer, so it was hidden instead of deleted." });
    load();
    return true;
  }

  async function savePlan() {
    if (!plan) return;
    const v = plan.v;
    const ok = await post({ action: "save_plan", id: plan.id, plan: { ...v, price: Number(v.price), credits: Number(v.credits), seats: Number(v.seats), sort: Number(v.sort), features: v.features.split("\n") } }, "plan");
    if (ok) { setPlan(null); setMsg({ ok: true, text: "Plan saved" }); }
  }
  async function savePack() {
    if (!pack) return;
    const v = pack.v;
    const ok = await post({ action: "save_pack", id: pack.id, pack: { ...v, price: Number(v.price), credits: Number(v.credits), sort: Number(v.sort) } }, "pack");
    if (ok) { setPack(null); setMsg({ ok: true, text: "Credit pack saved" }); }
  }

  if (error) return <div className="p-8 text-[14px] text-slate-600">{error}</div>;
  if (!data) return <PageLoader />;
  const c = data.config;

  const tabs: Array<[Tab, string]> = [["plans", "Plans"], ["packs", "Credit packs"], ["payments", "Payments"], ["subscriptions", "Subscriptions"], ["setup", "Setup"]];

  return (
    <div className="px-6 sm:px-8 py-6 max-w-[1200px]">
      <h1 className="text-[26px] font-semibold text-slate-900">Billing</h1>
      <p className="text-[14px] text-slate-500 mt-1">Plans and credit packs Harvin enterprise customers can buy, and every payment.</p>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 font-semibold ${c.configured ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
          {c.configured ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}{c.configured ? `Razorpay connected · ${c.mode === "live" ? "Live" : "Test"} mode` : "Razorpay keys not set"}
        </span>
        <span className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 font-semibold ${c.webhook ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
          {c.webhook ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}{c.webhook ? "Webhook secret set" : "Webhook secret not set"}
        </span>
      </div>

      <nav className="mt-5 flex gap-1 border-b border-slate-200 overflow-x-auto">
        {tabs.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`relative h-10 px-4 text-[13.5px] font-semibold whitespace-nowrap ${tab === k ? "text-slate-900" : "text-slate-500 hover:text-slate-800"}`}>
            {l}{tab === k && <span className="absolute left-2 right-2 -bottom-px h-[2px] bg-slate-900" />}
          </button>
        ))}
      </nav>

      {msg && <p className={`mt-4 text-[13px] ${msg.ok ? "text-emerald-700" : "text-rose-600"}`}>{msg.text}</p>}

      {tab === "plans" && (
        <div className="mt-5 space-y-4">
          {plan ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-[15px] font-semibold text-slate-900">{plan.id ? "Edit plan" : "New plan"}</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Name"><input className={input} value={plan.v.name} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, name: e.target.value } })} placeholder="e.g. Growth" /></Field>
                <Field label="Billing"><select className={input} value={plan.v.interval} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, interval: e.target.value as "monthly" } })}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></Field>
                <Field label="Price (₹, incl. GST)" hint="Changing the price only affects new subscribers."><input className={input} inputMode="decimal" value={plan.v.price} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, price: e.target.value.replace(/[^\d.]/g, "") } })} placeholder="e.g. 24999" /></Field>
                <Field label="Credits every month"><input className={input} inputMode="numeric" value={plan.v.credits} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, credits: e.target.value.replace(/\D/g, "") } })} placeholder="e.g. 5000" /></Field>
                <Field label="Seats" hint="Sets the workspace seat count while subscribed. 0 leaves seats unchanged."><input className={input} inputMode="numeric" value={plan.v.seats} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, seats: e.target.value.replace(/\D/g, "") } })} placeholder="e.g. 10" /></Field>
                <Field label="Order"><input className={input} inputMode="numeric" value={plan.v.sort} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, sort: e.target.value.replace(/\D/g, "") } })} /></Field>
                <div className="sm:col-span-2"><Field label="Short description"><input className={input} value={plan.v.description} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, description: e.target.value } })} placeholder="e.g. For teams running outbound every day" /></Field></div>
                <div className="sm:col-span-2"><Field label="Features (one per line)"><textarea className={`${input} h-24 py-2`} value={plan.v.features} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, features: e.target.value } })} /></Field></div>
                <label className="flex items-center gap-2 text-[13.5px] text-slate-700"><input type="checkbox" checked={plan.v.highlight} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, highlight: e.target.checked } })} />Mark as most popular</label>
                <label className="flex items-center gap-2 text-[13.5px] text-slate-700"><input type="checkbox" checked={plan.v.active} onChange={(e) => setPlan({ ...plan, v: { ...plan.v, active: e.target.checked } })} />Show to customers</label>
              </div>
              <div className="mt-5 flex gap-2">
                <button type="button" disabled={busy === "plan"} onClick={() => void savePlan()} className="h-9 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">{busy === "plan" && <Loader2 size={13} className="animate-spin" />}Save plan</button>
                <button type="button" onClick={() => setPlan(null)} className="h-9 px-4 rounded-lg border border-slate-300 text-[13px] font-semibold text-slate-700">Cancel</button>
              </div>
            </section>
          ) : (
            <button type="button" onClick={() => setPlan({ id: "", v: { ...EMPTY_PLAN } })} className="h-9 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5"><Plus size={14} />Add plan</button>
          )}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[720px] text-[13.5px]">
              <thead><tr className="border-b border-slate-200 text-left text-[12px] font-semibold uppercase tracking-wide text-slate-400"><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Billing</th><th className="px-4 py-3 text-right">Price</th><th className="px-4 py-3 text-right">Credits / mo</th><th className="px-4 py-3 text-right">Seats</th><th className="px-4 py-3">Visible</th><th className="px-4 py-3" /></tr></thead>
              <tbody>
                {data.plans.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No plans yet.</td></tr>}
                {data.plans.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3 font-semibold text-slate-900">{p.name}{p.highlight && <span className="ml-2 text-[11px] font-semibold text-slate-400">POPULAR</span>}</td>
                    <td className="px-4 py-3 capitalize text-slate-600">{p.interval}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{inr(p.price)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.credits.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.seats || "Unchanged"}</td>
                    <td className="px-4 py-3">{p.active ? "Yes" : "Hidden"}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button type="button" aria-label="Edit" onClick={() => setPlan({ id: p.id, v: { name: p.name, description: p.description, interval: p.interval as "monthly", price: String(p.price), credits: String(p.credits), seats: String(p.seats), features: p.features.join("\n"), highlight: p.highlight, active: p.active, sort: String(p.sort) } })} className="w-8 h-8 inline-grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><Pencil size={14} /></button>
                      <button type="button" aria-label="Delete" disabled={!!busy} onClick={() => void post({ action: "delete_plan", id: p.id }, `del:${p.id}`)} className="w-8 h-8 inline-grid place-items-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600">{busy === `del:${p.id}` ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "packs" && (
        <div className="mt-5 space-y-4">
          {pack ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-[15px] font-semibold text-slate-900">{pack.id ? "Edit credit pack" : "New credit pack"}</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Name"><input className={input} value={pack.v.name} onChange={(e) => setPack({ ...pack, v: { ...pack.v, name: e.target.value } })} placeholder="e.g. Starter pack" /></Field>
                <Field label="Credits"><input className={input} inputMode="numeric" value={pack.v.credits} onChange={(e) => setPack({ ...pack, v: { ...pack.v, credits: e.target.value.replace(/\D/g, "") } })} placeholder="e.g. 1000" /></Field>
                <Field label="Price (₹, incl. GST)"><input className={input} inputMode="decimal" value={pack.v.price} onChange={(e) => setPack({ ...pack, v: { ...pack.v, price: e.target.value.replace(/[^\d.]/g, "") } })} placeholder="e.g. 4999" /></Field>
                <Field label="Order"><input className={input} inputMode="numeric" value={pack.v.sort} onChange={(e) => setPack({ ...pack, v: { ...pack.v, sort: e.target.value.replace(/\D/g, "") } })} /></Field>
                <label className="flex items-center gap-2 text-[13.5px] text-slate-700"><input type="checkbox" checked={pack.v.active} onChange={(e) => setPack({ ...pack, v: { ...pack.v, active: e.target.checked } })} />Show to customers</label>
              </div>
              <div className="mt-5 flex gap-2">
                <button type="button" disabled={busy === "pack"} onClick={() => void savePack()} className="h-9 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">{busy === "pack" && <Loader2 size={13} className="animate-spin" />}Save pack</button>
                <button type="button" onClick={() => setPack(null)} className="h-9 px-4 rounded-lg border border-slate-300 text-[13px] font-semibold text-slate-700">Cancel</button>
              </div>
            </section>
          ) : (
            <button type="button" onClick={() => setPack({ id: "", v: { ...EMPTY_PACK } })} className="h-9 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5"><Plus size={14} />Add credit pack</button>
          )}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full min-w-[600px] text-[13.5px]">
              <thead><tr className="border-b border-slate-200 text-left text-[12px] font-semibold uppercase tracking-wide text-slate-400"><th className="px-4 py-3">Pack</th><th className="px-4 py-3 text-right">Credits</th><th className="px-4 py-3 text-right">Price</th><th className="px-4 py-3 text-right">Per credit</th><th className="px-4 py-3">Visible</th><th className="px-4 py-3" /></tr></thead>
              <tbody>
                {data.packs.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No credit packs yet.</td></tr>}
                {data.packs.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3 font-semibold text-slate-900">{p.name}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.credits.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{inr(p.price)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-500">{inr(Math.round((p.price / p.credits) * 100) / 100)}</td>
                    <td className="px-4 py-3">{p.active ? "Yes" : "Hidden"}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button type="button" aria-label="Edit" onClick={() => setPack({ id: p.id, v: { name: p.name, credits: String(p.credits), price: String(p.price), active: p.active, sort: String(p.sort) } })} className="w-8 h-8 inline-grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><Pencil size={14} /></button>
                      <button type="button" aria-label="Delete" disabled={!!busy} onClick={() => void post({ action: "delete_pack", id: p.id }, `del:${p.id}`)} className="w-8 h-8 inline-grid place-items-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600">{busy === `del:${p.id}` ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "payments" && (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[860px] text-[13.5px]">
            <thead><tr className="border-b border-slate-200 text-left text-[12px] font-semibold uppercase tracking-wide text-slate-400"><th className="px-4 py-3">Date</th><th className="px-4 py-3">Company</th><th className="px-4 py-3">Description</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3">Method</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Payment ID</th></tr></thead>
            <tbody>
              {data.payments.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No payments yet.</td></tr>}
              {data.payments.map((p) => (
                <tr key={p.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{day(p.at)}</td>
                  <td className="px-4 py-3 text-slate-900">{p.company}</td>
                  <td className="px-4 py-3 text-slate-700">{p.label}{p.mode === "test" && <span className="ml-2 text-[11px] font-semibold text-slate-400">TEST</span>}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{inr(p.amount)}</td>
                  <td className="px-4 py-3 capitalize text-slate-600">{p.method || "Not available"}</td>
                  <td className="px-4 py-3">{p.status === "paid" ? <span className="text-emerald-700 font-semibold">Paid</span> : <span title={p.error} className="text-rose-600 font-semibold">Failed</span>}</td>
                  <td className="px-4 py-3 font-mono text-[12px] text-slate-500">{p.paymentId || "Not available"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "subscriptions" && (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-[13.5px]">
            <thead><tr className="border-b border-slate-200 text-left text-[12px] font-semibold uppercase tracking-wide text-slate-400"><th className="px-4 py-3">Company</th><th className="px-4 py-3">Plan</th><th className="px-4 py-3 text-right">Price</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Renews / ends</th></tr></thead>
            <tbody>
              {data.subscriptions.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-500">No subscriptions yet.</td></tr>}
              {data.subscriptions.map((s) => (
                <tr key={s.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 text-slate-900">{s.company}</td>
                  <td className="px-4 py-3 text-slate-700">{s.plan?.name} <span className="text-slate-400 capitalize">· {s.plan?.interval}</span>{s.mode === "test" && <span className="ml-2 text-[11px] font-semibold text-slate-400">TEST</span>}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{inr(s.plan?.price || 0)}</td>
                  <td className="px-4 py-3 capitalize">{s.cancelAtEnd && s.status === "active" ? "Cancels at period end" : s.status}</td>
                  <td className="px-4 py-3 text-slate-600">{day(s.currentEnd) || "Not available"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "setup" && (
        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 text-[13.5px] text-slate-700">
          <div>
            <p className="font-semibold text-slate-900">1. API keys</p>
            <p className="mt-1">{c.configured ? `Connected in ${c.mode} mode.` : "Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the app environment (Razorpay Dashboard → Account & Settings → API Keys)."}</p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">2. Webhook</p>
            <p className="mt-1">In Razorpay Dashboard → Webhooks, add this URL, set a secret, and save the same secret as RAZORPAY_WEBHOOK_SECRET.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="rounded-lg bg-slate-100 px-3 py-2 font-mono text-[12.5px] break-all">{c.webhookUrl}</code>
              <button type="button" aria-label="Copy webhook URL" onClick={() => void navigator.clipboard?.writeText(c.webhookUrl)} className="w-8 h-8 shrink-0 inline-grid place-items-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50"><Copy size={14} /></button>
            </div>
            <p className="mt-2">Active events: <span className="text-slate-500">{EVENTS.join(", ")}</span></p>
          </div>
          <div>
            <p className="font-semibold text-slate-900">3. Subscriptions</p>
            <p className="mt-1">Plans need Razorpay Subscriptions enabled on the account. Each plan is created in Razorpay automatically the first time someone subscribes to it.</p>
          </div>
        </section>
      )}
    </div>
  );
}
