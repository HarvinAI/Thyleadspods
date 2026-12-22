"use client";

import { useEffect, useRef, useState } from "react";
import { Gem, ListPlus, Loader2 } from "lucide-react";
import { CREDIT_RATES, MAX_FIND_COMPANIES, companyCredits, creditsLabel } from "@/lib/enterprise/pricing";

const RATE = CREDIT_RATES.findCompanies.toLocaleString("en-US", { maximumFractionDigits: 3 });

export default function SaveList({ total, busy, onSave }: { total: number; busy: boolean; onSave: (count: number) => void }) {
  const [open, setOpen] = useState(false);
  const [want, setWant] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const max = Math.max(1, Math.min(MAX_FIND_COMPANIES, total));
  const count = Math.max(1, Math.min(max, want || 1));
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open}
        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-800 whitespace-nowrap hover:border-slate-300">
        <ListPlus size={15} />Save as list
      </button>
      {open && (
        <div role="dialog" aria-label="Save as list" className="absolute right-0 top-11 z-30 w-[290px] rounded-xl border border-slate-200 bg-white shadow-xl p-4 space-y-3">
          <label className="flex items-center justify-between gap-3 text-[13px] text-slate-700">Companies to save
            <input type="number" autoFocus min={1} max={max} value={want || ""} onChange={(e) => setWant(Math.max(0, Math.round(Number(e.target.value) || 0)))} onBlur={() => setWant(count)}
              className="h-9 w-[96px] px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] tabular-nums text-slate-900 focus:outline-none focus:border-slate-400" />
          </label>
          <p className="flex items-center gap-1.5 text-[12.5px] text-slate-500 tabular-nums"><Gem size={12} />{RATE} per company · {creditsLabel(companyCredits(count))}</p>
          <button type="button" onClick={() => onSave(count)} disabled={busy} className="w-full inline-flex items-center justify-center gap-2 h-9 rounded-lg bg-[var(--primary)] text-white text-[13px] font-semibold hover:opacity-90 disabled:opacity-60">
            {busy && <Loader2 size={14} className="animate-spin" />}Save list
          </button>
        </div>
      )}
    </div>
  );
}
