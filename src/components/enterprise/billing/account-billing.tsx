"use client";

import { peekJson, rememberJson } from "@/lib/client-swr";
import { withBase } from "@/lib/base-path";
import { money } from "@/lib/billing/currency";
import { tierOfKey } from "@/lib/enterprise/pricing";
import { useEffect, useState } from "react";
import { Check, CreditCard, Loader2, Smartphone, Wallet, Landmark } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import PlansPanel from "@/components/enterprise/billing/plans-panel";

type Instrument = { method: string; last4: string; network: string; type: string; issuer: string; vpa: string; bank: string; wallet: string; usedFor?: string };
type Address = { name: string; company: string; email: string; gstin: string; line1: string; line2: string; city: string; state: string; pincode: string; country: string };
type Payment = { id: string; status: string; amount: number; currency?: string; label: string; at: string; mode: string; error: string };
type Summary = {
  configured: boolean; mode: string; seats: number; companyName: string; currency?: string;
  wallet: { monthlyAllowance: number; allowanceLeft: number; topupLeft: number; balance: number; rolloverLeft?: number; packsLeft?: number; permanentLeft?: number; lots?: Array<{ id: string; left: number; expiresAt: string; source: string }>; freeReveals?: number };
  tier?: string;
  subscription: { planId: string; plan: { name: string; interval: string; price: number; credits: number; seats: number; currency?: string; usdPrice?: number }; status: string; cancelAtEnd: boolean; currentEnd: string | null } | null;
  currentPlan: { name: string; description: string; features: string[]; credits: number; seats: number } | null;
  payments: Payment[]; address: Address | null; paymentMethod: Instrument | null; payer: { name: string; email: string };
};
type Usage = { loading: boolean; error: string; total: number; active: number; extra: Array<[string, string]> };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const nextReset = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const isIndia = (c: string) => /^india$/i.test(String(c || "").trim());
const EMPTY_ADDRESS: Address = { name: "", company: "", email: "", gstin: "", line1: "", line2: "", city: "", state: "", pincode: "", country: "India" };
const inputCls = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13.5px] text-slate-800 focus:outline-none focus:border-[#8B2E3A]";

function CardMark({ network }: { network: string }) {
  const n = network.toLowerCase();
  if (n.includes("master")) return <span className="flex -space-x-2"><span className="w-6 h-6 rounded-full bg-[#EB001B]" /><span className="w-6 h-6 rounded-full bg-[#F79E1B] opacity-90" /></span>;
  if (n.includes("visa")) return <span className="text-[17px] font-black italic tracking-tight text-[#1A1F71]">VISA</span>;
  if (n.includes("rupay")) return <span className="text-[13px] font-black italic text-[#0B5DAB]">RuPay</span>;
  if (n.includes("amex") || n.includes("american")) return <span className="text-[12px] font-black text-[#2E77BB]">AMEX</span>;
  return <CreditCard size={22} className="text-slate-500" />;
}

function methodView(m: Instrument): { mark: React.ReactNode; title: string; sub: string } {
  if (m.method === "card") {
    const kind = [m.network, m.type].filter(Boolean).join(" ");
    return { mark: <CardMark network={m.network} />, title: m.last4 ? `•••• ${m.last4}` : "Card", sub: [kind ? `${kind} card` : "Card", m.issuer].filter(Boolean).join(" · ") };
  }
  if (m.method === "upi") return { mark: <Smartphone size={22} className="text-slate-600" />, title: m.vpa || "UPI", sub: "UPI" };
  if (m.method === "netbanking") return { mark: <Landmark size={22} className="text-slate-600" />, title: m.bank || "Net banking", sub: "Net banking" };
  if (m.method === "wallet") return { mark: <Wallet size={22} className="text-slate-600" />, title: m.wallet || "Wallet", sub: "Wallet" };
  return { mark: <CreditCard size={22} className="text-slate-500" />, title: m.method || "Payment method", sub: "" };
}

function BillCard({ title, action, footer, children, id, className }: { title: string; action?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; id?: string; className?: string }) {
  return (
    <section id={id} className={cx("scroll-mt-24 rounded-xl border border-slate-200 bg-white flex flex-col min-w-0", className)}>
      <div className="flex items-center justify-between gap-3 px-7 pt-5">
        <h2 className="text-[16px] text-slate-900">{title}</h2>
        {action}
      </div>
      <div className="px-7 py-4 flex-1 flex flex-col gap-3">{children}</div>
      {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-7 py-3">{footer}</div>}
    </section>
  );
}

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cx("rounded-xl bg-slate-50 px-5 py-4", className)}>{children}</div>;
}

function Stat({ k, v, hint }: { k: string; v: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 px-4 py-3">
      <p className="text-[12.5px] text-slate-500">{k}</p>
      <p className="mt-0.5 text-[18px] text-slate-900 tabular-nums">{v}</p>
      {hint && <p className="mt-0.5 text-[12px] leading-snug text-slate-500">{hint}</p>}
    </div>
  );
}

export default function AccountBilling({ actor, fallbackName, initialView = "overview" }: { actor: string; fallbackName: string; initialView?: "overview" | "plans"; bare?: boolean }) {
  const [view, setView] = useState<"overview" | "plans">(initialView);
  const [data, setData] = useState<Summary | null>(() => (actor ? peekJson<Summary>(`/api/billing?actor=${encodeURIComponent(actor)}`) || null : null));
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [usageTab, setUsageTab] = useState<"credits" | "phone" | "mailboxes">("credits");
  const [phone, setPhone] = useState<Usage | null>(null);
  const [mail, setMail] = useState<Usage | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [editAddr, setEditAddr] = useState<Address | null>(null);
  const [addrBusy, setAddrBusy] = useState(false);
  const [addrErr, setAddrErr] = useState("");
  const [methodNote, setMethodNote] = useState(false);

  useEffect(() => {
    if (!actor) return;
    let off = false;
    const url = `/api/billing?actor=${encodeURIComponent(actor)}`;
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (off) return;
        if (!r.ok) { setError(j.error || "Couldn't load billing details. Refresh the page to try again."); return; }
        setError("");
        rememberJson(url, j);
        setData(j as Summary);
      })
      .catch(() => { if (!off) setError("Couldn't load billing details. Refresh the page to try again."); });
    return () => { off = true; };
  }, [actor, tick]);

  useEffect(() => {
    if (!actor || usageTab !== "phone" || phone) return;
    let off = false;
    const t = window.setTimeout(() => {
      setPhone({ loading: true, error: "", total: 0, active: 0, extra: [] });
      fetch(`/api/dialer/numbers?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
        .then(async (r) => {
          const j = await r.json().catch(() => ({})) as { configured?: boolean; error?: string; numbers?: Array<{ status?: string; assignedTo?: string[]; country_code?: string }> };
          if (off) return;
          if (!r.ok || j.configured === false) { setPhone({ loading: false, error: j.error || "Calling isn't set up for this workspace yet.", total: 0, active: 0, extra: [] }); return; }
          const nums = j.numbers || [];
          const active = nums.filter((n) => n.status === "Active").length;
          const assigned = nums.filter((n) => (n.assignedTo || []).length > 0).length;
          const countries = new Set(nums.map((n) => n.country_code).filter(Boolean)).size;
          setPhone({ loading: false, error: "", total: nums.length, active, extra: [["Assigned to people", String(assigned)], ["Inactive", String(nums.length - active)], ["Countries", countries ? String(countries) : "Not available"]] });
        })
        .catch(() => { if (!off) setPhone({ loading: false, error: "Couldn't load phone numbers. Try again.", total: 0, active: 0, extra: [] }); });
    }, 0);
    return () => { off = true; window.clearTimeout(t); };
  }, [actor, usageTab, phone]);

  useEffect(() => {
    if (!actor || usageTab !== "mailboxes" || mail) return;
    let off = false;
    const t = window.setTimeout(() => {
      setMail({ loading: true, error: "", total: 0, active: 0, extra: [] });
      fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
        .then(async (r) => {
          const j = await r.json().catch(() => ({})) as { error?: string; mailboxes?: Array<{ connected?: boolean; verified?: boolean; ownerEmail?: string; platformError?: string }> };
          if (off) return;
          if (!r.ok) { setMail({ loading: false, error: j.error || "Couldn't load mailboxes. Try again.", total: 0, active: 0, extra: [] }); return; }
          const rows = j.mailboxes || [];
          const connected = rows.filter((m) => m.connected).length;
          const owners = new Set(rows.map((m) => (m.ownerEmail || "").toLowerCase()).filter(Boolean)).size;
          const issues = rows.filter((m) => m.platformError).length;
          setMail({ loading: false, error: "", total: rows.length, active: connected, extra: [["Verified", String(rows.filter((m) => m.verified).length)], ["People sending", String(owners)], ["Need attention", String(issues)]] });
        })
        .catch(() => { if (!off) setMail({ loading: false, error: "Couldn't load mailboxes. Try again.", total: 0, active: 0, extra: [] }); });
    }, 0);
    return () => { off = true; window.clearTimeout(t); };
  }, [actor, usageTab, mail]);

  async function saveAddress() {
    if (!editAddr) return;
    setAddrBusy(true); setAddrErr("");
    const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "address", address: editAddr }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setAddrBusy(false);
    if (!r?.ok) { setAddrErr(j.error || "Couldn't save the address. Try again."); return; }
    setEditAddr(null);
    setTick((t) => t + 1);
  }

  const openPlans = () => { setView("plans"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  if (view === "plans") return <PlansPanel onBack={() => { setView("overview"); setTick((t) => t + 1); }} />;

  if (error) return <p className="text-[14px] text-slate-600">{error}</p>;
  if (!data) return <div className="py-16 grid place-items-center"><Loader2 size={22} className="animate-spin text-slate-400" /></div>;

  const sub = data.subscription;
  const w = data.wallet;
  const tier = tierOfKey(data.tier);
  const planName = sub ? sub.plan.name : tier.name;
  const blurb = sub ? data.currentPlan?.description || "" : tier.key === "free" ? "Upgrade any time to see every company and export your data." : tier.blurb;
  const status = !sub ? { tone: "slate" as const, text: tier.key === "free" ? "Free" : "Custom" }
    : sub.cancelAtEnd ? { tone: "amber" as const, text: "Cancels at period end" }
    : sub.status === "active" ? { tone: "green" as const, text: "Active" }
    : sub.status === "authenticated" ? { tone: "blue" as const, text: "Activating" }
    : sub.status === "pending" ? { tone: "amber" as const, text: "Payment due" }
    : { tone: "red" as const, text: "Payment failed" };
  const includes = [
    sub ? (sub.plan.interval === "yearly" ? `${sub.plan.credits.toLocaleString()} credits per year, granted up front` : `${sub.plan.credits.toLocaleString()} credits per month`)
      : tier.key === "free" ? `${tier.credits?.toLocaleString()} one-time credits` : `${w.monthlyAllowance.toLocaleString()} credits per month`,
    tier.seats === null ? "Unlimited seats" : `${tier.seats} ${tier.seats === 1 ? "seat" : "seats"}`,
    ...(sub ? data.currentPlan?.features || [] : tier.inclusions),
  ].filter((f, i, all) => all.indexOf(f) === i);
  const lotsLeft = w.packsLeft ?? 0;
  const soonest = (w.lots || [])[0];
  const used = Math.max(0, w.monthlyAllowance - w.allowanceLeft);
  const usedPct = w.monthlyAllowance ? Math.round((used / w.monthlyAllowance) * 100) : 0;
  const paid = data.payments;
  const rows = showAll ? paid : paid.slice(0, 5);
  const pm = data.paymentMethod ? methodView(data.paymentMethod) : null;
  const a = data.address;
  const scrollToHistory = () => document.getElementById("billing-history")?.scrollIntoView({ behavior: "smooth", block: "start" });

  const usage = usageTab === "phone" ? phone : usageTab === "mailboxes" ? mail : null;
  const noun = usageTab === "phone" ? "phone numbers" : "mailboxes";
  const per = sub?.plan.interval === "yearly" ? "year" : "month";
  const dateLine = sub
    ? sub.cancelAtEnd ? `Access ends ${day(sub.currentEnd) || "at the end of this period"}` : sub.currentEnd ? `Renews ${day(sub.currentEnd)}` : "Renewal date pending"
    : `Monthly credits reset ${nextReset()}`;
  const chip = (text: string, tone: "neutral" | "warn" | "bad" = "neutral") => (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap h-6 px-2 rounded-md border text-[12px] font-medium",
      tone === "bad" ? "border-rose-200 text-rose-600" : tone === "warn" ? "border-amber-200 text-amber-700" : "border-slate-200 text-slate-600")}>{text}</span>
  );
  const statusTone = status.tone === "red" ? "bad" : status.tone === "amber" ? "warn" : "neutral";
  const btn = "inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap";
  const primary = "inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-[#8B2E3A] text-[13px] font-semibold text-white hover:bg-[#7A2833] whitespace-nowrap";
  const label = (t: string) => Array.from(new Set(t.split(" · ").map((x) => x.trim()).filter(Boolean))).join(" · ");
  const price = !sub ? money(0, "USD") : sub.plan.usdPrice != null ? money(sub.plan.usdPrice, "USD") : money(sub.plan.price, sub.plan.currency || "USD");
  const openAddr = () => setEditAddr(a ? { ...EMPTY_ADDRESS, ...a } : { ...EMPTY_ADDRESS, name: data.payer?.name || fallbackName, company: data.companyName, email: data.payer?.email || "" });
  const linkBtn = "text-[13px] text-slate-500 hover:text-slate-900 underline-offset-4 hover:underline";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)] gap-5">
        <BillCard title="Plan" action={<button type="button" onClick={openPlans} className={linkBtn}>Compare plans</button>}
          footer={<><button type="button" onClick={scrollToHistory} className={btn}>View invoices</button><button type="button" onClick={openPlans} className={primary}>{sub ? "Manage plan" : "Upgrade plan"}</button></>}>
          <Panel>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-[14.5px] text-slate-800">Current plan</p>
              {status.text !== planName && chip(status.text, statusTone)}
            </div>
            <p className="mt-3"><span className="text-[32px] leading-none text-slate-900">{planName}</span><span className="ml-2 text-[16px] text-slate-500 tabular-nums">{price} / {per}</span></p>
            {blurb && <p className="mt-2 text-[13.5px] text-slate-500">{blurb}</p>}
            <p className={cx("mt-3 text-[14px]", sub?.cancelAtEnd ? "text-amber-700" : "text-slate-500")}>{dateLine}</p>
          </Panel>
          <div>
            <p className="mt-1 mb-2.5 text-[13px] text-slate-500">Plan includes</p>
            <ul className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-2.5">
              {includes.map((f) => (
                <li key={f} className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-2.5 text-[13.5px] text-slate-800">
                  <Check size={14} className="shrink-0 text-slate-500" /><span>{f}</span>
                </li>
              ))}
            </ul>
          </div>
        </BillCard>

        <BillCard title={usageTab === "credits" ? "Credits" : usageTab === "phone" ? "Phone numbers" : "Mailboxes"}
          footer={usageTab === "credits" ? <button type="button" onClick={openPlans} className={primary}>Buy credits</button> : <a href={withBase(usageTab === "phone" ? "/dialer" : "/mailboxes")} className={btn}>Manage {noun}</a>}>
          {!DATA_BUILDING_ONLY && (
            <div className="grid grid-cols-3 p-1 rounded-xl border border-slate-200">
              {([["credits", "Credits"], ["phone", "Phone numbers"], ["mailboxes", "Mailboxes"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setUsageTab(k)} aria-pressed={usageTab === k}
                  className={cx("h-8 rounded-lg text-[13px] transition-colors", usageTab === k ? "bg-slate-900 text-white" : "text-slate-700 hover:text-slate-900")}>{l}</button>
              ))}
            </div>
          )}
          {usageTab === "credits" ? (
            <>
              <Panel className="flex-1 flex flex-col justify-between gap-3">
                <p className="text-[14.5px] text-slate-800">Credits available</p>
                <p><span className="text-[32px] leading-none text-slate-900 tabular-nums">{w.balance.toLocaleString()}</span></p>
                <div>
                  <div className="flex items-center justify-between text-[13px] text-slate-500 mb-1.5"><span>Monthly credits used</span><span className="tabular-nums text-slate-700">{used.toLocaleString()} / {w.monthlyAllowance.toLocaleString()}</span></div>
                  <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden" role="progressbar" aria-valuenow={usedPct} aria-valuemin={0} aria-valuemax={100} aria-label="Monthly credits used">
                    <div className={cx("h-full rounded-full", usedPct >= 90 ? "bg-rose-400" : "bg-[var(--select)]")} style={{ width: `${Math.min(100, usedPct)}%` }} />
                  </div>
                  <p className="mt-3 text-[13.5px] text-slate-500">Resets <span className="font-medium text-slate-800">{nextReset()}</span></p>
                </div>
              </Panel>
              <div className="grid grid-cols-1 @min-[480px]:grid-cols-3 gap-2.5">
                <Stat k="Monthly left" v={w.allowanceLeft.toLocaleString()} hint={`${100 - Math.min(100, usedPct)}% left`} />
                {w.rolloverLeft ? <Stat k="Rolled over" v={w.rolloverLeft.toLocaleString()} hint="Expires this month" /> : <Stat k="Included" v={w.monthlyAllowance.toLocaleString()} hint={`Per ${per}`} />}
                <Stat k="Packs" v={lotsLeft.toLocaleString()} hint={soonest ? `Expires ${new Date(soonest.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : (w.permanentLeft ? `+${w.permanentLeft.toLocaleString()} bonus, no expiry` : "Last 12 months")} />
              </div>
            </>
          ) : !usage || usage.loading ? (
            <div className="flex-1 py-10 grid place-items-center"><Loader2 size={20} className="animate-spin text-slate-400" /></div>
          ) : usage.error ? (
            <p className="flex-1 py-4 text-[13.5px] text-slate-500">{usage.error}</p>
          ) : (
            <>
              <Panel><p className="text-[14.5px] text-slate-800">{usageTab === "phone" ? "Phone numbers" : "Mailboxes"}</p><p className="mt-3 text-[32px] leading-none text-slate-900 tabular-nums">{usage.total}</p></Panel>
              <div className="grid grid-cols-2 gap-2.5">
                <Stat k={usageTab === "phone" ? "Active" : "Connected"} v={String(usage.active)} />
                {usage.extra.map(([k, v]) => <Stat key={k} k={k} v={v} />)}
              </div>
            </>
          )}
        </BillCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)] gap-5">
        <BillCard id="billing-history" title="Billing history"
          action={paid.length > 5 ? <button type="button" onClick={() => setShowAll((v) => !v)} className={linkBtn}>{showAll ? "Show less" : `View all ${paid.length}`}</button> : undefined}>
          {paid.length === 0 ? (
            <Panel className="flex-1 grid place-items-center py-10 text-center">
              <div><p className="text-[14px] text-slate-800">No payments yet</p><p className="mt-0.5 text-[13px] text-slate-500">Your invoices will appear here after your first payment.</p></div>
            </Panel>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[560px] text-[13.5px]">
                <thead><tr className="h-10 text-left text-[11.5px] font-medium uppercase tracking-wide text-slate-500 border-b border-slate-200"><th className="px-4 font-medium">Date</th><th className="px-4 font-medium">Description</th><th className="px-4 font-medium text-right">Amount</th><th className="px-4 font-medium">Status</th><th className="px-4 font-medium text-right">Invoice</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((p) => (
                    <tr key={p.id} className="h-12 hover:bg-slate-50">
                      <td className="px-4 whitespace-nowrap text-slate-600">{day(p.at)}</td>
                      <td className="px-4 text-slate-900">{label(p.label)}{p.mode === "test" && <span className="ml-2 align-middle">{chip("Test")}</span>}</td>
                      <td className="px-4 text-right tabular-nums text-slate-900 whitespace-nowrap">{money(p.amount, p.currency)}</td>
                      <td className="px-4">{p.status === "paid" ? <span className="text-slate-700">Paid</span> : <span title={p.error} className="text-rose-500">Failed</span>}</td>
                      <td className="px-4 text-right">{p.status === "paid" ? <a href={withBase(`/billing/receipt/${p.id}`)} target="_blank" rel="noreferrer" className="text-slate-700 underline-offset-4 hover:underline hover:text-slate-900">View</a> : <span className="text-slate-400">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </BillCard>

        <BillCard title="Payment details">
          <Panel>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[14.5px] text-slate-800">Payment method</p>
              <button type="button" onClick={() => setMethodNote((v) => !v)} className={linkBtn}>Update</button>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <span className="w-12 h-8 rounded-md border border-slate-200 bg-white grid place-items-center shrink-0">{pm ? pm.mark : <CreditCard size={18} className="text-slate-400" />}</span>
              <div className="min-w-0">
                {pm ? (<><p className="text-[15px] text-slate-900 truncate">{pm.title}</p><p className="text-[12.5px] text-slate-500 capitalize truncate">{pm.sub}</p></>)
                  : (<><p className="text-[14px] text-slate-900">No payment method on file</p><p className="text-[12.5px] text-slate-500">Saved securely when you first pay.</p></>)}
              </div>
            </div>
            {methodNote && (
              <p className="mt-3 text-[12.5px] leading-relaxed text-slate-500">
                {sub ? "Your plan renews on the card or UPI you subscribed with. To change it, cancel and resubscribe with the new method, or contact our team for help." : "You choose a payment method each time you buy a plan or credits, so there's nothing to update."}
                {sub && <button type="button" onClick={() => window.dispatchEvent(new Event("harvin:support"))} className="ml-1 text-slate-800 underline underline-offset-4">Contact support</button>}
              </p>
            )}
          </Panel>
          <Panel className="flex-1">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[14.5px] text-slate-800">Billing address</p>
              {!editAddr && <button type="button" onClick={openAddr} className={linkBtn}>{a ? "Edit" : "Add"}</button>}
            </div>
            <div className="mt-3">
              {editAddr ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {([["name", "Full name"], ["company", "Company name"], ["email", "Billing email"], ["gstin", "GSTIN"]] as const).filter(([k]) => k !== "gstin" || isIndia(editAddr.country)).map(([k, l]) => (
                  <input key={k} aria-label={l} placeholder={l} className={cx(inputCls, k === "gstin" && "uppercase", k === "email" && !isIndia(editAddr.country) && "sm:col-span-2")} value={editAddr[k]} onChange={(e) => setEditAddr({ ...editAddr, [k]: k === "gstin" ? e.target.value.toUpperCase() : e.target.value })} />
                ))}
                <input aria-label="Address line 1" placeholder="Address line 1" className={cx(inputCls, "sm:col-span-2")} value={editAddr.line1} onChange={(e) => setEditAddr({ ...editAddr, line1: e.target.value })} />
                <input aria-label="Address line 2" placeholder="Address line 2 (optional)" className={cx(inputCls, "sm:col-span-2")} value={editAddr.line2} onChange={(e) => setEditAddr({ ...editAddr, line2: e.target.value })} />
                {([["city", "City"], ["state", "State"], ["pincode", "PIN code"], ["country", "Country"]] as const).map(([k, l]) => (
                  <input key={k} aria-label={l} placeholder={l} className={inputCls} value={editAddr[k]} onChange={(e) => setEditAddr({ ...editAddr, [k]: e.target.value })} />
                ))}
              </div>
              {addrErr && <p className="text-[12.5px] text-rose-600">{addrErr}</p>}
              <div className="flex gap-2">
                <button type="button" disabled={addrBusy} onClick={() => void saveAddress()} className={cx(primary, "disabled:opacity-50")}>{addrBusy && <Loader2 size={13} className="animate-spin" />}Save address</button>
                <button type="button" onClick={() => { setEditAddr(null); setAddrErr(""); }} className={btn}>Cancel</button>
              </div>
            </div>
              ) : a ? (
                <div className="text-[13.5px] text-slate-700 leading-relaxed">
                  <p className="text-slate-900">{a.name}<span className="ml-2 align-middle">{chip(isIndia(a.country) ? "India · GST" : "International")}</span></p>
                  {a.company && <p>{a.company}</p>}
                  {a.email && <p className="text-slate-500">{a.email}</p>}
                  {(a.line1 || a.line2) && <p>{[a.line1, a.line2].filter(Boolean).join(", ")}</p>}
                  {[a.city, a.state, a.pincode, a.country].some(Boolean) && <p>{[a.city, a.state].filter(Boolean).join(", ")}{a.pincode ? ` – ${a.pincode}` : ""}{a.country ? `${a.city || a.state || a.pincode ? ", " : ""}${a.country}` : ""}</p>}
                  {a.gstin && <p className="text-slate-500">GSTIN {a.gstin}</p>}
                  {!a.line1 && <p className="mt-1 text-[12.5px] text-amber-700">Add a street address to show it on your invoices.</p>}
                </div>
              ) : (
                <p className="text-[13px] text-slate-500">Add your address and GSTIN to show them on your invoices.</p>
              )}
            </div>
          </Panel>
        </BillCard>
      </div>
    </div>
  );
}
