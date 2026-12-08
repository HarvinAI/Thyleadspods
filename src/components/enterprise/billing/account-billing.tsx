"use client";

import { peekJson, rememberJson } from "@/lib/client-swr";
import { withBase } from "@/lib/base-path";
import { money } from "@/lib/billing/currency";
import { tierOfKey } from "@/lib/enterprise/pricing";
import { useEffect, useState } from "react";
import { BarChart3, CheckCircle2, CreditCard, FileText, Loader2, MapPin, Receipt, Settings, Smartphone, Wallet, Landmark } from "lucide-react";
import { Button, Card, cx } from "@/components/enterprise/head/kit";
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

export default function AccountBilling({ actor, fallbackName, initialView = "overview", bare = false }: { actor: string; fallbackName: string; initialView?: "overview" | "plans"; bare?: boolean }) {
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

  const header = bare ? null : (
    <>
      <h3 className="text-[24px] font-bold text-slate-900">Account &amp; billing</h3>
      <p className="text-[14px] text-slate-500 mb-5">Manage your subscription, usage and billing details.</p>
    </>
  );
  if (error) return <div>{header}<p className="text-[14px] text-slate-600">{error}</p></div>;
  if (!data) return <div>{header}<div className="py-16 grid place-items-center"><Loader2 size={22} className="animate-spin text-slate-400" /></div></div>;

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
  const pillTone: Record<string, string> = {
    green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    amber: "bg-amber-50 text-amber-700 ring-amber-200",
    blue: "bg-sky-50 text-sky-700 ring-sky-200",
    red: "bg-rose-50 text-rose-700 ring-rose-200",
    slate: "bg-slate-100 text-slate-600 ring-slate-200",
  };
  const pill = (tone: string, text: string) => (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-semibold ring-1 ring-inset", pillTone[tone] || pillTone.slate)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />{text}
    </span>
  );
  const iconBox = (Icon: typeof Receipt, tone: string) => <span className={cx("w-9 h-9 rounded-lg grid place-items-center", tone)}><Icon size={17} /></span>;
  const stat = (k: string, v: string, hint?: string) => (
    <div key={k} className="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-3 min-w-0">
      <p className="text-[11.5px] font-medium uppercase tracking-wide text-slate-500 truncate">{k}</p>
      <p className="mt-1 text-[16px] font-semibold text-slate-900 tabular-nums truncate">{v}</p>
      {hint && <p className="text-[11.5px] text-slate-500 truncate">{hint}</p>}
    </div>
  );
  const segBtn = "h-8 px-3 rounded-md text-[12.5px] font-semibold whitespace-nowrap transition-colors";

  return (
    <div>
      {header}
      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[1.5fr_1fr] gap-5 items-stretch">
        <Card className="h-full flex flex-col" bodyClassName="flex-1 flex flex-col" title="Subscription" icon={iconBox(Receipt, "bg-[#FAEFF1] text-[#8B2E3A]")}
          action={<button type="button" onClick={openPlans} className="text-[13px] font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap">Compare plans →</button>}>
          <div className="rounded-xl border border-slate-200 p-5 @min-[820px]:p-6 flex-1 flex flex-col">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-medium uppercase tracking-wide text-slate-500">Current plan</p>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h4 className="text-[26px] leading-tight font-bold text-slate-900">{planName}</h4>
                  <p className="whitespace-nowrap text-[18px] font-semibold text-slate-900 tabular-nums">{!sub ? money(0, "USD") : sub.plan.usdPrice != null ? money(sub.plan.usdPrice, "USD") : money(sub.plan.price, sub.plan.currency || "USD")}<span className="text-[13px] font-medium text-slate-500"> / {per}</span></p>
                </div>
                {blurb && <p className="mt-1 text-[13.5px] text-slate-500">{blurb}</p>}
              </div>
              {pill(status.tone, status.text)}
            </div>
            <p className={cx("mt-3 text-[13px]", sub?.cancelAtEnd ? "text-amber-700" : "text-slate-600")}>{dateLine}</p>
            <div className="mt-5 border-t border-slate-100 pt-4">
              <p className="text-[12px] font-medium uppercase tracking-wide text-slate-500 mb-2.5">Plan includes</p>
              <ul className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-x-6 gap-y-2">
                {includes.map((f) => <li key={f} className="flex items-center gap-2 text-[13.5px] text-slate-700 min-w-0"><CheckCircle2 size={15} className="text-emerald-500 shrink-0" /><span className="truncate">{f}</span></li>)}
              </ul>
            </div>
            <div className="mt-auto pt-5 flex flex-wrap items-center gap-2.5">
              <Button variant="primary" icon={Settings} onClick={openPlans} className="whitespace-nowrap">{sub ? "Manage plan" : "Upgrade plan"}</Button>
              <Button icon={FileText} onClick={scrollToHistory} className="whitespace-nowrap">View invoices</Button>
            </div>
          </div>
        </Card>

        <Card className="h-full flex flex-col" bodyClassName="flex-1 flex flex-col" title="Usage and add-ons" icon={iconBox(BarChart3, "bg-blue-50 text-blue-600")}>
          {!DATA_BUILDING_ONLY && (
            <div className="inline-flex self-start max-w-full overflow-x-auto rounded-lg bg-slate-100 p-1 mb-5">
              {([["credits", "Credits"], ["phone", "Phone numbers"], ["mailboxes", "Mailboxes"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setUsageTab(k)} className={cx(segBtn, usageTab === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>{l}</button>
              ))}
            </div>
          )}
          {usageTab === "credits" ? (
            <>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-[12px] font-medium uppercase tracking-wide text-slate-500">Credits available</p>
                  <p className="text-[30px] leading-tight font-bold text-slate-900 tabular-nums">{w.balance.toLocaleString()}</p>
                </div>
                <span className="whitespace-nowrap text-[12.5px] text-slate-500">Resets {nextReset()}</span>
              </div>
              <div className="mt-4">
                <div className="flex items-center justify-between text-[12.5px] text-slate-600 mb-1.5">
                  <span>Monthly credits used</span>
                  <span className="tabular-nums font-medium text-slate-800">{used.toLocaleString()} / {w.monthlyAllowance.toLocaleString()}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={usedPct} aria-valuemin={0} aria-valuemax={100} aria-label="Monthly credits used">
                  <div className={cx("h-full rounded-full", usedPct >= 90 ? "bg-rose-500" : usedPct >= 70 ? "bg-amber-500" : "bg-[#8B2E3A]")} style={{ width: `${Math.min(100, usedPct)}%` }} />
                </div>
              </div>
              <div className="mt-4 grid grid-cols-1 @min-[480px]:grid-cols-3 gap-2.5">
                {stat("Monthly left", w.allowanceLeft.toLocaleString(), `${100 - Math.min(100, usedPct)}% remaining`)}
                {w.rolloverLeft ? stat("Rolled over", w.rolloverLeft.toLocaleString(), "Used first, expires this month") : stat("Included", w.monthlyAllowance.toLocaleString(), `per ${per}`)}
                {stat("Packs and annual", lotsLeft.toLocaleString(), soonest ? `Next expiry ${new Date(soonest.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : (w.permanentLeft ? `${w.permanentLeft.toLocaleString()} bonus, never expires` : "Packs last 12 months"))}
              </div>
              <div className="mt-auto pt-5"><Button icon={Settings} onClick={openPlans}>Buy credits</Button></div>
            </>
          ) : (
            <>
              {!usage || usage.loading ? (
                <div className="flex-1 py-10 grid place-items-center"><Loader2 size={20} className="animate-spin text-slate-400" /></div>
              ) : usage.error ? (
                <p className="flex-1 py-6 text-[13.5px] text-slate-500">{usage.error}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <p className="text-[12px] font-medium uppercase tracking-wide text-slate-500">{usageTab === "phone" ? "Phone numbers" : "Mailboxes"}</p>
                      <p className="text-[30px] leading-tight font-bold text-slate-900 tabular-nums">{usage.total}</p>
                    </div>
                    {usage.total - usage.active > 0 && pill("green", `${usage.total - usage.active} available`)}
                  </div>
                  <div className="mt-4 grid grid-cols-2 @min-[480px]:grid-cols-4 gap-2.5">
                    {stat(usageTab === "phone" ? "Active" : "Connected", String(usage.active))}
                    {usage.extra.map(([k, v]) => stat(k, v))}
                  </div>
                </>
              )}
              <div className="mt-auto pt-5"><Button icon={Settings} href={usageTab === "phone" ? "/dialer" : "/mailboxes"}>Manage {noun}</Button></div>
            </>
          )}
        </Card>

        <div id="billing-history" className="scroll-mt-24 h-full">
          <Card className="h-full flex flex-col" bodyClassName="flex-1 flex flex-col" title="Billing history" icon={iconBox(FileText, "bg-blue-50 text-blue-600")}
            action={paid.length > 5 ? <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[13px] font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap">{showAll ? "Show less" : `View all ${paid.length} →`}</button> : undefined}>
            {paid.length === 0 ? (
              <div className="flex-1 grid place-items-center rounded-xl border border-dashed border-slate-200 py-10 text-center">
                <div>
                  <span className="mx-auto w-10 h-10 rounded-full bg-slate-100 text-slate-400 grid place-items-center"><FileText size={18} /></span>
                  <p className="mt-2 text-[13.5px] font-medium text-slate-700">No payments yet</p>
                  <p className="text-[12.5px] text-slate-500">Your invoices will appear here after your first payment.</p>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[560px] text-[13.5px]">
                  <thead><tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 bg-slate-50 border-b border-slate-200"><th className="px-4 py-2.5">Date</th><th className="px-4 py-2.5">Description</th><th className="px-4 py-2.5 text-right">Amount</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5 text-right">Invoice</th></tr></thead>
                  <tbody>
                    {rows.map((p, i) => (
                      <tr key={p.id} className={cx("border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors", i % 2 === 1 && "bg-slate-50/40")}>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600">{day(p.at)}</td>
                        <td className="px-4 py-3 text-slate-900">{p.label}{p.mode === "test" && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">TEST</span>}</td>
                        <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">{money(p.amount, p.currency)}</td>
                        <td className="px-4 py-3">{p.status === "paid" ? pill("green", "Paid") : <span title={p.error}>{pill("red", "Failed")}</span>}</td>
                        <td className="px-4 py-3 text-right">{p.status === "paid" ? <a href={withBase(`/billing/receipt/${p.id}`)} target="_blank" rel="noreferrer" className="font-semibold text-[#8B2E3A] hover:underline">View</a> : <span className="text-slate-400">Not available</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <Card className="h-full flex flex-col" bodyClassName="flex-1 flex flex-col" title="Payment method" icon={iconBox(CreditCard, "bg-[#FAEFF1] text-[#8B2E3A]")}>
          <div className="flex items-center gap-4 rounded-xl border border-slate-200 p-4">
            <span className="w-14 h-10 rounded-lg bg-slate-100 grid place-items-center shrink-0">{pm ? pm.mark : <CreditCard size={20} className="text-slate-400" />}</span>
            <div className="flex-1 min-w-0">
              {pm ? (
                <><p className="text-[15px] font-semibold text-slate-900 truncate">{pm.title}</p><p className="text-[12.5px] text-slate-500 capitalize truncate">{pm.sub}</p></>
              ) : (
                <><p className="text-[14px] font-semibold text-slate-900">No payment method on file</p><p className="text-[12.5px] text-slate-500">Your method is saved securely when you first pay.</p></>
              )}
            </div>
            <button type="button" onClick={() => setMethodNote((v) => !v)} className="shrink-0 h-8 px-3 rounded-lg border border-slate-200 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">Update</button>
          </div>
          {methodNote && (
            <div className="mt-3 rounded-lg bg-slate-50 px-4 py-3 text-[12.5px] text-slate-600">
              {sub ? "Your plan renews on the card or UPI you subscribed with. To change it, cancel and resubscribe with the new method, or contact our team for help." : "You choose a payment method each time you buy a plan or credits, so there's nothing to update."}
              {sub && <button type="button" onClick={() => window.dispatchEvent(new Event("harvin:support"))} className="ml-1 font-semibold text-[#8B2E3A] hover:underline">Contact support</button>}
            </div>
          )}
          <div className="mt-4 flex-1 rounded-xl border border-slate-200 p-4">
            {editAddr ? (
              <div className="space-y-3">
                <p className="text-[14px] font-semibold text-slate-900 flex items-center gap-2"><MapPin size={16} className="text-slate-500" />Billing address</p>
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
                  <button type="button" disabled={addrBusy} onClick={() => void saveAddress()} className="h-9 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">{addrBusy && <Loader2 size={13} className="animate-spin" />}Save address</button>
                  <button type="button" onClick={() => { setEditAddr(null); setAddrErr(""); }} className="h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700">Cancel</button>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3">
                <MapPin size={18} className="text-slate-500 mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] font-semibold text-slate-900 flex flex-wrap items-center gap-2">Billing address
                    {a && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{isIndia(a.country) ? "India · GST" : "International"}</span>}
                  </p>
                  {a ? (
                    <p className="mt-0.5 text-[13px] text-slate-600 leading-relaxed">
                      {a.name}{a.company && <span className="block">{a.company}</span>}
                      {a.email && <span className="block">{a.email}</span>}
                      {(a.line1 || a.line2) && <span className="block">{[a.line1, a.line2].filter(Boolean).join(", ")}</span>}
                      {[a.city, a.state, a.pincode, a.country].some(Boolean) && <span className="block">{[a.city, a.state].filter(Boolean).join(", ")}{a.pincode ? ` – ${a.pincode}` : ""}{a.country ? `${a.city || a.state || a.pincode ? ", " : ""}${a.country}` : ""}</span>}
                      {a.gstin && <span className="block">GSTIN {a.gstin}</span>}
                      {!a.line1 && <span className="mt-1 block text-[12.5px] text-amber-700">Add a street address to show it on your invoices.</span>}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[13px] text-slate-500">Add your address and GSTIN to show them on your invoices.</p>
                  )}
                </div>
                <button type="button" onClick={() => setEditAddr(a ? { ...EMPTY_ADDRESS, ...a } : { ...EMPTY_ADDRESS, name: data.payer?.name || fallbackName, company: data.companyName, email: data.payer?.email || "" })}
                  className="shrink-0 h-8 px-3 rounded-lg border border-slate-200 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">{a ? "Edit" : "Add"}</button>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
