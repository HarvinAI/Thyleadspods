"use client";

import { useEffect, useState } from "react";
import { BarChart3, CheckCircle2, CreditCard, FileText, Loader2, MapPin, Receipt, Settings, Smartphone, Wallet, Landmark } from "lucide-react";
import { Badge, Button, Card, cx } from "@/components/enterprise/head/kit";
import PlansPanel from "@/components/enterprise/billing/plans-panel";

type Instrument = { method: string; last4: string; network: string; type: string; issuer: string; vpa: string; bank: string; wallet: string; usedFor?: string };
type Address = { name: string; company: string; email: string; gstin: string; line1: string; line2: string; city: string; state: string; pincode: string; country: string };
type Payment = { id: string; status: string; amount: number; label: string; at: string; mode: string; error: string };
type Summary = {
  configured: boolean; mode: string; seats: number; companyName: string;
  wallet: { monthlyAllowance: number; allowanceLeft: number; topupLeft: number; balance: number };
  subscription: { planId: string; plan: { name: string; interval: string; price: number; credits: number; seats: number }; status: string; cancelAtEnd: boolean; currentEnd: string | null } | null;
  currentPlan: { name: string; description: string; features: string[]; credits: number; seats: number } | null;
  payments: Payment[]; address: Address | null; paymentMethod: Instrument | null; payer: { name: string; email: string };
};
type Usage = { loading: boolean; error: string; total: number; active: number; extra: Array<[string, string]> };

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const nextReset = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const EMPTY_ADDRESS: Address = { name: "", company: "", email: "", gstin: "", line1: "", line2: "", city: "", state: "", pincode: "", country: "India" };
const inputCls = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13.5px] text-slate-800 focus:outline-none focus:border-[#C94C1E]";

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

export default function AccountBilling({ actor, fallbackName, initialView = "overview" }: { actor: string; fallbackName: string; initialView?: "overview" | "plans" }) {
  const [view, setView] = useState<"overview" | "plans">(initialView);
  const [data, setData] = useState<Summary | null>(null);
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

  useEffect(() => {
    if (!actor || usageTab !== "phone" || phone) return;
    let off = false;
    const t = window.setTimeout(() => {
      setPhone({ loading: true, error: "", total: 0, active: 0, extra: [] });
      fetch(`/api/dialer/numbers?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
        .then(async (r) => {
          const j = await r.json().catch(() => ({})) as { configured?: boolean; error?: string; numbers?: Array<{ status?: string; assignedTo?: string[]; country_code?: string }> };
          if (off) return;
          if (!r.ok || j.configured === false) { setPhone({ loading: false, error: j.error || "Calling isn't set up for your workspace yet.", total: 0, active: 0, extra: [] }); return; }
          const nums = j.numbers || [];
          const active = nums.filter((n) => n.status === "Active").length;
          const assigned = nums.filter((n) => (n.assignedTo || []).length > 0).length;
          const countries = new Set(nums.map((n) => n.country_code).filter(Boolean)).size;
          setPhone({ loading: false, error: "", total: nums.length, active, extra: [["Assigned to people", String(assigned)], ["Idle numbers", String(nums.length - active)], ["Countries", countries ? String(countries) : "Not available"]] });
        })
        .catch(() => { if (!off) setPhone({ loading: false, error: "Could not load phone numbers.", total: 0, active: 0, extra: [] }); });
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
          if (!r.ok) { setMail({ loading: false, error: j.error || "Could not load mailboxes.", total: 0, active: 0, extra: [] }); return; }
          const rows = j.mailboxes || [];
          const connected = rows.filter((m) => m.connected).length;
          const owners = new Set(rows.map((m) => (m.ownerEmail || "").toLowerCase()).filter(Boolean)).size;
          const issues = rows.filter((m) => m.platformError).length;
          setMail({ loading: false, error: "", total: rows.length, active: connected, extra: [["Verified", String(rows.filter((m) => m.verified).length)], ["People sending", String(owners)], ["Needing attention", String(issues)]] });
        })
        .catch(() => { if (!off) setMail({ loading: false, error: "Could not load mailboxes.", total: 0, active: 0, extra: [] }); });
    }, 0);
    return () => { off = true; window.clearTimeout(t); };
  }, [actor, usageTab, mail]);

  async function saveAddress() {
    if (!editAddr) return;
    setAddrBusy(true); setAddrErr("");
    const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "address", address: editAddr }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setAddrBusy(false);
    if (!r?.ok) { setAddrErr(j.error || "Could not save the address."); return; }
    setEditAddr(null);
    setTick((t) => t + 1);
  }

  const openPlans = () => { setView("plans"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  if (view === "plans") return <PlansPanel onBack={() => { setView("overview"); setTick((t) => t + 1); }} />;

  const header = (
    <>
      <h3 className="text-[24px] font-bold text-slate-900">Account &amp; Billing</h3>
      <p className="text-[14px] text-slate-500 mb-5">Manage your Harvin subscription, usage and billing details.</p>
    </>
  );
  if (error) return <div>{header}<p className="text-[14px] text-slate-600">{error}</p></div>;
  if (!data) return <div>{header}<div className="py-16 grid place-items-center"><Loader2 size={22} className="animate-spin text-slate-400" /></div></div>;

  const sub = data.subscription;
  const w = data.wallet;
  const planName = sub ? sub.plan.name : "Free";
  const blurb = sub ? data.currentPlan?.description || "" : "Get started with Harvin. Upgrade any time for more credits.";
  const status = !sub ? { tone: "slate" as const, text: "Free" }
    : sub.cancelAtEnd ? { tone: "amber" as const, text: "Cancels at period end" }
    : sub.status === "active" ? { tone: "green" as const, text: "Active" }
    : sub.status === "authenticated" ? { tone: "blue" as const, text: "Starting" }
    : sub.status === "pending" ? { tone: "amber" as const, text: "Payment due" }
    : { tone: "red" as const, text: "Payment failed" };
  const includes = [
    `${(sub ? sub.plan.credits : w.monthlyAllowance).toLocaleString()} credits every month`,
    `${(sub && sub.plan.seats ? sub.plan.seats : data.seats).toLocaleString()} team seats`,
    ...(sub ? data.currentPlan?.features || [] : []),
  ];
  const used = Math.max(0, w.monthlyAllowance - w.allowanceLeft);
  const usedPct = w.monthlyAllowance ? Math.round((used / w.monthlyAllowance) * 100) : 0;
  const paid = data.payments;
  const rows = showAll ? paid : paid.slice(0, 5);
  const pm = data.paymentMethod ? methodView(data.paymentMethod) : null;
  const a = data.address;
  const scrollToHistory = () => document.getElementById("billing-history")?.scrollIntoView({ behavior: "smooth", block: "start" });

  const usage = usageTab === "phone" ? phone : usageTab === "mailboxes" ? mail : null;
  const noun = usageTab === "phone" ? "Phone Numbers" : "Mailboxes";

  return (
    <div>
      {header}
      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[1.45fr_1fr] gap-5">
        <Card title="Harvin Subscription" icon={<span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Receipt size={17} /></span>}>
          <div className="grid grid-cols-1 @min-[820px]:grid-cols-[1.3fr_1fr] gap-5">
            <div className="rounded-xl border border-slate-200 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="text-[13px] text-slate-500">Current Plan</p><p className="text-[24px] font-bold text-slate-900 mt-1">{planName}</p>{blurb && <p className="text-[13px] text-slate-500 mt-1">{blurb}</p>}</div>
                <Badge tone={status.tone}>{status.text}</Badge>
              </div>
              <div className="grid grid-cols-3 gap-3 border-t border-slate-100 mt-5 pt-4">
                <div><p className="text-[15px] font-semibold text-slate-900">{sub ? `${inr(sub.plan.price)} / ${sub.plan.interval === "yearly" ? "year" : "month"}` : "₹0"}</p><p className="text-[12.5px] text-slate-500">Plan cost</p></div>
                <div><p className="text-[15px] font-semibold text-slate-900">{sub?.plan.interval === "yearly" ? "Yearly" : "Monthly"}</p><p className="text-[12.5px] text-slate-500">Billing cycle</p></div>
                <div><p className="text-[15px] font-semibold text-slate-900">{sub ? (sub.cancelAtEnd ? day(sub.currentEnd) || "Not available" : day(sub.currentEnd) || "Not available") : nextReset()}</p><p className="text-[12.5px] text-slate-500">{sub ? (sub.cancelAtEnd ? "Plan ends" : "Next billing date") : "Credits reset"}</p></div>
              </div>
              <div className="flex flex-wrap gap-3 mt-5">
                <Button variant="primary" icon={Settings} onClick={openPlans}>{sub ? "Manage Subscription" : "Upgrade Plan"}</Button>
                <Button icon={FileText} onClick={scrollToHistory}>View Invoices</Button>
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-5">
              <p className="text-[14px] font-semibold text-slate-900 mb-3">Plan includes</p>
              <ul className="space-y-2.5">{includes.map((f) => <li key={f} className="flex items-center gap-2.5 text-[13.5px] text-slate-700"><CheckCircle2 size={16} className="text-emerald-500 shrink-0" />{f}</li>)}</ul>
              <button type="button" onClick={openPlans} className="mt-4 text-[13.5px] font-semibold text-blue-600 hover:underline">View all plans →</button>
            </div>
          </div>
        </Card>

        <Card title="Usage & Add-ons" icon={<span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 grid place-items-center"><BarChart3 size={17} /></span>}>
          <div className="inline-flex flex-wrap rounded-xl border border-slate-200 p-1 mb-4">
            {([["credits", "Credits"], ["phone", "Phone Numbers"], ["mailboxes", "Mailboxes"]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setUsageTab(k)} className={cx("px-4 py-2 rounded-lg text-[13.5px] font-semibold", usageTab === k ? "bg-[#FEF3EE] text-[#C94C1E] border-b-2 border-[#C94C1E]" : "text-slate-600 hover:text-slate-900")}>{l}</button>
            ))}
          </div>
          {usageTab === "credits" ? (
            <>
              <div className="grid grid-cols-2 border-b border-slate-100 pb-4">
                <div><p className="text-[13px] text-slate-500">Credits Available</p><p className="text-[26px] font-bold text-slate-900 tabular-nums">{w.balance.toLocaleString()}</p></div>
                <div className="border-l border-slate-100 pl-5"><p className="text-[13px] text-slate-500">Monthly Credits Left</p><p className="text-[26px] font-bold text-slate-900 inline-flex flex-wrap items-center gap-3 tabular-nums">{w.allowanceLeft.toLocaleString()}<Badge tone="green">resets {nextReset().replace(/, \d{4}$/, "")}</Badge></p></div>
              </div>
              <div className="grid grid-cols-3 gap-3 pt-4">
                {[["Credits included", `${w.monthlyAllowance.toLocaleString()} / month`], ["Used this month", `${used.toLocaleString()} (${usedPct}%)`], ["Purchased credits", `${w.topupLeft.toLocaleString()} left`]].map(([k, v]) => (
                  <div key={k}><p className="text-[12.5px] text-slate-500">{k}</p><p className="text-[14px] font-semibold text-slate-900 mt-1 tabular-nums">{v}</p></div>
                ))}
              </div>
              <Button icon={Settings} className="mt-5" onClick={openPlans}>Buy Credits</Button>
            </>
          ) : (
            <>
              {!usage || usage.loading ? (
                <div className="py-10 grid place-items-center"><Loader2 size={20} className="animate-spin text-slate-400" /></div>
              ) : usage.error ? (
                <p className="py-6 text-[13.5px] text-slate-500">{usage.error}</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 border-b border-slate-100 pb-4">
                    <div><p className="text-[13px] text-slate-500">{usageTab === "phone" ? "Phone Numbers" : "Mailboxes"}</p><p className="text-[26px] font-bold text-slate-900 tabular-nums">{usage.total}</p></div>
                    <div className="border-l border-slate-100 pl-5"><p className="text-[13px] text-slate-500">{usageTab === "phone" ? "Active Numbers" : "Connected Mailboxes"}</p><p className="text-[26px] font-bold text-slate-900 inline-flex flex-wrap items-center gap-3 tabular-nums">{usage.active}{usage.total - usage.active > 0 && <Badge tone="green">{usage.total - usage.active} available</Badge>}</p></div>
                  </div>
                  <div className="grid grid-cols-3 gap-3 pt-4">
                    {usage.extra.map(([k, v]) => <div key={k}><p className="text-[12.5px] text-slate-500">{k}</p><p className="text-[14px] font-semibold text-slate-900 mt-1 tabular-nums">{v}</p></div>)}
                  </div>
                </>
              )}
              <Button icon={Settings} className="mt-5" href={usageTab === "phone" ? "/dialer" : "/mailboxes"}>Manage {noun}</Button>
            </>
          )}
        </Card>

        <div id="billing-history" className="scroll-mt-24">
          <Card title="Billing History" icon={<span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 grid place-items-center"><FileText size={17} /></span>}
            action={paid.length > 5 ? <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[13.5px] font-semibold text-blue-600">{showAll ? "Show less" : "View All →"}</button> : undefined}>
            {paid.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-slate-400">No payments yet. Receipts appear here after your first payment.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-[13.5px]">
                  <thead><tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 bg-slate-50"><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Description</th><th className="px-3 py-2.5">Amount</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Invoice</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-3 whitespace-nowrap">{day(p.at)}</td>
                        <td className="px-3 py-3">{p.label}{p.mode === "test" && <span className="ml-2 text-[10.5px] font-semibold text-slate-400">TEST</span>}</td>
                        <td className="px-3 py-3 tabular-nums">{inr(p.amount)}</td>
                        <td className="px-3 py-3">{p.status === "paid" ? <Badge tone="green">Paid</Badge> : <span title={p.error}><Badge tone="red">Failed</Badge></span>}</td>
                        <td className="px-3 py-3">{p.status === "paid" ? <a href={`/billing/receipt/${p.id}`} target="_blank" rel="noreferrer" className="text-blue-600 underline underline-offset-2">View</a> : <span className="text-slate-400">Not available</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <Card title="Payment Method" icon={<span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><CreditCard size={17} /></span>}>
          <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-slate-100">
            <span className="w-16 h-12 rounded-xl bg-slate-100 grid place-items-center shrink-0">{pm ? pm.mark : <CreditCard size={22} className="text-slate-400" />}</span>
            <div className="flex-1 min-w-0">
              {pm ? (
                <><p className="text-[16px] font-semibold text-slate-900 truncate">{pm.title}</p><p className="text-[13px] text-slate-500 capitalize">{pm.sub}</p></>
              ) : (
                <><p className="text-[15px] font-semibold text-slate-900">No payment method yet</p><p className="text-[13px] text-slate-500">Saved securely with your first payment.</p></>
              )}
            </div>
            <Button onClick={() => setMethodNote((v) => !v)}>Update</Button>
          </div>
          {methodNote && (
            <div className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-[13px] text-slate-600">
              {sub ? "Your plan renews on the card or UPI you subscribed with. To switch, cancel the plan and subscribe again with the new method, or ask our team to help." : "You choose how to pay each time you buy a plan or credits, so there's nothing to update here."}
              {sub && <button type="button" onClick={() => window.dispatchEvent(new Event("harvin:support"))} className="ml-1 font-semibold text-[#C94C1E] hover:underline">Contact support</button>}
            </div>
          )}
          <div className="flex items-start gap-4 pt-4">
            <MapPin size={20} className="text-slate-500 mt-0.5 shrink-0" />
            {editAddr ? (
              <div className="flex-1 min-w-0 space-y-3">
                <p className="text-[14px] font-semibold text-slate-900">Billing Address</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {([["name", "Full name"], ["company", "Company name"], ["email", "Billing email"], ["gstin", "GSTIN (optional)"]] as const).map(([k, l]) => (
                    <input key={k} aria-label={l} placeholder={l} className={inputCls} value={editAddr[k]} onChange={(e) => setEditAddr({ ...editAddr, [k]: e.target.value })} />
                  ))}
                  <input aria-label="Address line 1" placeholder="Address line 1" className={cx(inputCls, "sm:col-span-2")} value={editAddr.line1} onChange={(e) => setEditAddr({ ...editAddr, line1: e.target.value })} />
                  <input aria-label="Address line 2" placeholder="Address line 2 (optional)" className={cx(inputCls, "sm:col-span-2")} value={editAddr.line2} onChange={(e) => setEditAddr({ ...editAddr, line2: e.target.value })} />
                  {([["city", "City"], ["state", "State"], ["pincode", "PIN code"], ["country", "Country"]] as const).map(([k, l]) => (
                    <input key={k} aria-label={l} placeholder={l} className={inputCls} value={editAddr[k]} onChange={(e) => setEditAddr({ ...editAddr, [k]: e.target.value })} />
                  ))}
                </div>
                {addrErr && <p className="text-[12.5px] text-rose-600">{addrErr}</p>}
                <div className="flex gap-2">
                  <button type="button" disabled={addrBusy} onClick={() => void saveAddress()} className="h-9 px-4 rounded-lg bg-[#C94C1E] text-white text-[13px] font-semibold disabled:opacity-50 inline-flex items-center gap-1.5">{addrBusy && <Loader2 size={13} className="animate-spin" />}Save address</button>
                  <button type="button" onClick={() => { setEditAddr(null); setAddrErr(""); }} className="h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700">Cancel</button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] font-semibold text-slate-900">Billing Address</p>
                  {a ? (
                    <p className="text-[13.5px] text-slate-600 leading-relaxed">
                      {a.name}{a.company && <span className="block">{a.company}</span>}
                      <span className="block">{[a.line1, a.line2].filter(Boolean).join(", ")}</span>
                      <span className="block">{[a.city, a.state].filter(Boolean).join(", ")}{a.pincode ? ` – ${a.pincode}` : ""}{a.country ? `, ${a.country}` : ""}</span>
                      {a.gstin && <span className="block">GSTIN {a.gstin}</span>}
                    </p>
                  ) : (
                    <p className="text-[13.5px] text-slate-500">Add the address and GSTIN to show on your receipts.</p>
                  )}
                </div>
                <Button onClick={() => setEditAddr(a ? { ...EMPTY_ADDRESS, ...a } : { ...EMPTY_ADDRESS, name: data.payer?.name || fallbackName, company: data.companyName, email: data.payer?.email || "" })}>{a ? "Edit" : "Add"}</Button>
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
