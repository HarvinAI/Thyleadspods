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
};


function methodText(p: Receipt["payment"]) {
  const i = p.instrument || {};
  if (p.method === "card") return [i.network, i.last4 ? `card ending ${i.last4}` : "card"].filter(Boolean).join(" ");
  if (p.method === "upi") return i.vpa ? `UPI (${i.vpa})` : "UPI";
  if (p.method === "netbanking") return i.bank ? `Net banking (${i.bank})` : "Net banking";
  if (p.method === "wallet") return i.wallet ? `Wallet (${i.wallet})` : "Wallet";
  return p.method || "Online payment";
}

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
        if (!r.ok) setError(j.error || "Couldn't load this receipt. Refresh the page to try again.");
        else setData(j as Receipt);
      })
      .catch(() => { if (!off) setError("Couldn't load this receipt. Refresh the page to try again."); });
    return () => { off = true; };
  }, [actor, id]);

  if (error) return <div className="p-10 text-[14px] text-slate-600">{error}</div>;
  if (!data) return <div className="p-16 grid place-items-center"><Loader2 size={22} className="animate-spin text-slate-400" /></div>;
  const p = data.payment;
  const b = data.billedTo;
  const when = new Date(p.at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="px-6 py-8 print:p-0">
      <div className="max-w-[760px] mx-auto">
        <div className="flex justify-end mb-4 print:hidden">
          <button type="button" onClick={() => window.print()} className="h-9 px-4 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2"><Printer size={15} />Print or save PDF</button>
        </div>
        <article className="bg-white rounded-2xl border border-slate-200 p-10 print:border-0 print:rounded-none print:p-0">
          <header className="flex items-start justify-between gap-6">
            <div className="flex items-center gap-3">
              <img src={HARVIN_LOGO} alt="Harvin" width={40} height={40} />
              <div><p className="text-[20px] font-bold text-slate-900">Harvin</p><p className="text-[12.5px] text-slate-500">harvin.ai</p></div>
            </div>
            <div className="text-right">
              <p className="text-[22px] font-semibold text-slate-900">Payment receipt</p>
              <p className="text-[13px] text-slate-500 mt-1">Receipt {data.number}</p>
              <p className="text-[13px] text-slate-500">{when}</p>
              {p.mode === "test" && <p className="mt-1 text-[11.5px] font-bold text-amber-600">Test payment · No charge made</p>}
            </div>
          </header>

          <section className="mt-10 grid grid-cols-2 gap-8 text-[13.5px]">
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">Billed to</p>
              {b ? (
                <div className="mt-2 text-slate-700 leading-relaxed">
                  <p className="font-semibold text-slate-900">{b.company || data.companyName || b.name}</p>
                  {b.company && <p>{b.name}</p>}
                  <p>{[b.line1, b.line2].filter(Boolean).join(", ")}</p>
                  <p>{[b.city, b.state].filter(Boolean).join(", ")}{b.pincode ? ` – ${b.pincode}` : ""}</p>
                  <p>{b.country}</p>
                  {b.gstin && <p>GSTIN {b.gstin}</p>}
                  {b.email && <p>{b.email}</p>}
                </div>
              ) : (
                <p className="mt-2 font-semibold text-slate-900">{data.companyName}</p>
              )}
            </div>
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">Payment</p>
              <div className="mt-2 text-slate-700 leading-relaxed">
                <p>Paid on {when}</p>
                <p className="capitalize">{methodText(p)}</p>
                <p className="font-mono text-[12px] text-slate-500 break-all">{p.paymentId}</p>
              </div>
            </div>
          </section>

          <table className="mt-10 w-full text-[13.5px]">
            <thead><tr className="border-b border-slate-200 text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-400"><th className="py-2.5">Description</th><th className="py-2.5 text-right">Amount</th></tr></thead>
            <tbody>
              <tr className="border-b border-slate-100"><td className="py-3 text-slate-900">{p.label}</td><td className="py-3 text-right tabular-nums">{money(p.amount, p.currency, true)}</td></tr>
            </tbody>
            <tfoot>
              <tr><td className="pt-4 text-right font-semibold text-slate-900">Total paid</td><td className="pt-4 text-right text-[16px] font-bold text-slate-900 tabular-nums">{money(p.amount, p.currency, true)}</td></tr>
              <tr><td colSpan={2} className="pt-1 text-right text-[12px] text-slate-500">Inclusive of applicable taxes</td></tr>
            </tfoot>
          </table>

          <p className="mt-12 text-[12px] text-slate-400">Keep this receipt for your records. For billing questions, contact support from the help menu in Harvin.</p>
        </article>
      </div>
    </div>
  );
}
