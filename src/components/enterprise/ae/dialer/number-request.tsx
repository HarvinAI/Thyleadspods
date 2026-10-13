"use client";

import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Headphones, Loader2, PhoneCall, ShieldCheck, Sparkles, X } from "lucide-react";
import { aeSend, fmtDate, useAeActor } from "@/components/enterprise/ae/ae-ui";

const COUNTRIES = ["India", "United States", "United Kingdom", "Australia", "Canada", "Singapore", "United Arab Emirates", "Germany"];

export default function NumberRequestCard() {
  const actor = useAeActor();
  const [state, setState] = useState<{ pending: boolean; requestedAt: string | null; country: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/ae/dialer/number-request?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off && j) setState(j); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [actor]);

  async function submit() {
    setBusy(true); setErr("");
    const r = await aeSend<{ pending: boolean; requestedAt: string; country: string }>("/api/ae/dialer/number-request", "POST", actor, { country, note });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setState({ pending: true, requestedAt: r.data.requestedAt, country: r.data.country });
    setOpen(false);
  }

  return (
    <section className="rounded-2xl border border-[#FCE3C8] bg-[#FFF5EC] p-5">
      <div className="flex items-start gap-4">
        <span className="w-12 h-12 rounded-full bg-white text-[#C94C1E] grid place-items-center shrink-0 shadow-sm"><PhoneCall size={20} /></span>
        <div className="min-w-0">
          <p className="text-[16px] font-bold text-slate-900">Need a new number?</p>
          <p className="mt-1 text-[13px] text-slate-600 leading-snug">Get a dedicated business number from Harvin and start calling in minutes. No setup hassle, full support.</p>
        </div>
      </div>
      {state?.pending ? (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-white border border-emerald-200 px-3.5 py-2.5 text-[13px] text-emerald-800">
          <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
          Requested{state.country ? ` a ${state.country} number` : ""}{state.requestedAt ? ` on ${fmtDate(new Date(state.requestedAt).getTime())}` : ""}. The Harvin team will set it up and it will show up here.
        </p>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="mt-4 inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[14px] font-semibold">
          Buy Number from Harvin <ArrowRight size={16} />
        </button>
      )}
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] text-slate-600">
        <span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} className="text-[#C94C1E]" /> Verified Numbers</span>
        <span className="inline-flex items-center gap-1.5"><Sparkles size={14} className="text-[#C94C1E]" /> Easy Setup</span>
        <span className="inline-flex items-center gap-1.5"><Headphones size={14} className="text-[#C94C1E]" /> Dedicated Support</span>
      </div>
      {open && (
        <div className="fixed inset-0 z-[80] bg-slate-900/30 grid place-items-center p-4" onClick={() => !busy && setOpen(false)}>
          <div className="w-full max-w-[440px] bg-white rounded-2xl shadow-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[17px] font-bold text-slate-900">Request a calling number</h3>
                <p className="text-[12.5px] text-slate-500 mt-0.5">The Harvin team provisions it on your dialer seat.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={16} /></button>
            </div>
            <label className="block mt-4 text-[12.5px] font-semibold text-slate-700 mb-1.5">Country</label>
            <select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-slate-200 text-[13.5px] bg-white">
              {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <label className="block mt-3 text-[12.5px] font-semibold text-slate-700 mb-1.5">Anything we should know? (optional)</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="e.g. local area code, calling hours"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-[13.5px] resize-none" />
            {err && <p className="mt-2 text-[12.5px] text-rose-600">{err}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700">Cancel</button>
              <button type="button" onClick={() => void submit()} disabled={busy} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold disabled:opacity-60">
                {busy && <Loader2 size={15} className="animate-spin" />} Send request
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
