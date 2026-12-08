"use client";

import { useEffect, useState } from "react";
import { money } from "@/lib/billing/currency";
import { Loader2, Printer } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { HARVIN_LOGO } from "@/lib/base-path";

type Receipt = {
  number: string; companyName: string;
  payment: { id: string; label: string; amount: number; currency: string; at: string; method: string; paymentId: string; kind: string; mode: string; instrument: { last4?: string; network?: string; vpa?: string; bank?: string; wallet?: string } | null };
  billedTo: { name: string; company: string; email: string; gstin: string; line1: string; line2: string; city: string; state: string; pincode: string; country: string } | null;
  seller?: { name: string; brand: string; lines: string[]; email: string; website: string; taxId: string; taxLabel: string };
};

function methodText(p: Receipt["payment"]) {
  const i = p.instrument || {};
  if (p.method === "card") return [i.network, i.last4 ? `card ending ${i.last4}` : "card"].filter(Boolean).join(" ");
  if (p.method === "upi") return i.vpa ? `UPI (${i.vpa})` : "UPI";
  if (p.method === "netbanking") return i.bank ? `Net banking (${i.bank})` : "Net banking";
  if (p.method === "wallet") return i.wallet ? `Wallet (${i.wallet})` : "Wallet";
  return p.method || "Online payment";
}

const cell = "py-2.5 text-[14px] tabular-nums";

export default function BillingReceipt({ id }: { id: string }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [data, setData] = useState<Receipt | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/billing?actor=${encodeURIComponent(actor)}&view=receipt&id=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (off) return;
        if (!r.ok) setError(j.error || "Couldn't load this invoice. Refresh the page to try again.");
        else setData(j as Receipt);
      })
      .catch(() => { if (!off) setError("Couldn't load this invoice. Refresh the page to try again."); });
    return () => { off = true; };
  }, [actor, id]);

  if (error) return <div className="p-10 text-[14px] text-slate-600">{error}</div>;
  if (!data) return <div className="p-16 grid place-items-center"><Loader2 size={22} className="animate-spin text-slate-400" /></div>;

  const p = data.payment;
  const b = data.billedTo;
  const s = data.seller;
  const cur = (p.currency || "USD").toUpperCase();
  const amt = money(p.amount, cur, true);
  const when = new Date(p.at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const billLines = b ? [
    b.company || data.companyName,
    b.company && b.name && b.name !== b.company ? b.name : "",
    b.line1, b.line2,
    [b.city, b.pincode].filter(Boolean).join(" "),
    b.state, b.country,
    b.email,
  ].filter(Boolean) : [data.companyName].filter(Boolean);

  return (
    <div className="invoice-page px-6 py-8 print:p-0">
      <style>{`@media print { @page { size: A4; margin: 14mm; } body * { visibility: hidden; } .invoice-sheet, .invoice-sheet * { visibility: visible; } .invoice-sheet { position: absolute; inset: 0; } }`}</style>
      <div className="max-w-[820px] mx-auto">
        <div className="flex justify-end mb-4 print:hidden">
          <button type="button" onClick={() => window.print()} className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2"><Printer size={15} />Download PDF</button>
        </div>

        <article className="invoice-sheet theme-static relative bg-white text-[#111] rounded-xl border border-slate-200 shadow-sm overflow-hidden print:border-0 print:shadow-none print:rounded-none">
          <div className="h-1.5 bg-[#8B2E3A]" />
          <div className="px-12 pt-10 pb-8 flex flex-col min-h-[1060px] print:min-h-0">
            <header className="flex items-start justify-between gap-8">
              <div>
                <h1 className="text-[30px] font-semibold tracking-tight">Invoice</h1>
                <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
                  <dt className="font-semibold">Invoice number</dt><dd className="font-semibold tabular-nums">{data.number}</dd>
                  <dt>Date of issue</dt><dd>{when}</dd>
                  <dt>Date paid</dt><dd>{when}</dd>
                </dl>
                {p.mode === "test" && <p className="mt-2 text-[12px] font-semibold text-amber-700">Test payment. No money was charged.</p>}
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <img src={HARVIN_LOGO} alt="" width={40} height={40} className="rounded-lg" />
                <span className="text-[28px] font-bold tracking-tight">{s?.brand || "Harvin"}</span>
              </div>
            </header>

            <section className="mt-10 grid grid-cols-2 gap-10 text-[14px] leading-[1.65]">
              <div>
                <p className="font-semibold">{s?.name || "Harvin"}</p>
                {(s?.lines || []).map((l) => <p key={l}>{l}</p>)}
                {s?.email && <p>{s.email}</p>}
                {s?.taxId && <p className="mt-1">{s.taxLabel} {s.taxId}</p>}
              </div>
              <div>
                <p className="font-semibold">Bill to</p>
                {billLines.map((l, i) => <p key={i} className={i === 0 ? "uppercase" : ""}>{l}</p>)}
                {b?.gstin && <p className="mt-1">GSTIN {b.gstin}</p>}
              </div>
            </section>

            <h2 className="mt-10 text-[22px] font-semibold tracking-tight tabular-nums">{amt} {cur} paid on {when}</h2>
            <p className="mt-1.5 text-[13.5px] text-slate-600">Paid with {methodText(p)}{p.paymentId ? <span className="text-slate-400"> · {p.paymentId}</span> : null}</p>

            <table className="mt-10 w-full">
              <thead>
                <tr className="border-b border-[#111] text-[13px]">
                  <th className="py-2 text-left font-normal">Description</th>
                  <th className="py-2 w-16 text-right font-normal">Qty</th>
                  <th className="py-2 w-32 text-right font-normal">Unit price</th>
                  <th className="py-2 w-32 text-right font-normal">Amount</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={`${cell} text-left`}>{p.label}</td>
                  <td className={`${cell} text-right`}>1</td>
                  <td className={`${cell} text-right`}>{amt}</td>
                  <td className={`${cell} text-right`}>{amt}</td>
                </tr>
              </tbody>
            </table>

            <div className="mt-4 ml-auto w-1/2 text-[14px]">
              <div className="flex justify-between border-t border-slate-200 py-1.5"><span>Subtotal</span><span className="tabular-nums">{amt}</span></div>
              <div className="flex justify-between border-t border-slate-200 py-1.5"><span>Total</span><span className="tabular-nums">{amt}</span></div>
              <div className="flex justify-between border-t border-slate-200 py-1.5 font-semibold"><span>Amount paid</span><span className="tabular-nums">{amt} {cur}</span></div>
              {cur === "INR" && <p className="pt-1 text-right text-[12px] text-slate-500">Inclusive of applicable taxes</p>}
            </div>

            <p className="mt-12 text-[13px] text-slate-600">Questions about this invoice? Email {s?.email || "admin@harvin.ai"}.</p>

            <footer className="mt-auto pt-10">
              <div className="border-t border-slate-200 pt-4 flex justify-between text-[12.5px] text-slate-600">
                <span className="tabular-nums">{data.number} · {amt} {cur} paid on {when}</span>
                <span>Page 1 of 1</span>
              </div>
            </footer>
          </div>
        </article>
      </div>
    </div>
  );
}
