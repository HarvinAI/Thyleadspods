"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Multi-select month filter. `selected` is an array of month names; an empty
// array means "All months". Reused across every dashboard month dropdown.
export default function MultiMonthSelect({ selected, onChange, size = "md", align = "right" }: { selected: string[]; onChange: (months: string[]) => void; size?: "sm" | "md"; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const inOrder = MONTHS.filter((m) => selected.includes(m));
  const label = inOrder.length === 0 ? "All months" : inOrder.length <= 2 ? inOrder.map((m) => m.slice(0, 3)).join(", ") : `${inOrder.length} months`;
  const toggle = (m: string) => onChange(selected.includes(m) ? selected.filter((x) => x !== m) : [...selected, m]);
  const textCls = size === "sm" ? "text-[13px]" : "text-sm";

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className={`flex items-center gap-1.5 ${textCls} font-medium text-slate-700 bg-transparent focus:outline-none cursor-pointer`} title="Filter by one or more months">
        <span className="whitespace-nowrap">{label}</span>
        <ChevronDown size={14} className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className={`absolute z-50 mt-2 w-52 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 max-h-[19rem] overflow-auto ${align === "left" ? "left-0" : "right-0"}`}>
          <button type="button" onClick={() => onChange([])} className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] font-semibold text-slate-800 hover:bg-slate-50">
            All months {selected.length === 0 && <Check size={14} className="text-[#C94C1E]" />}
          </button>
          <div className="h-px bg-slate-100 my-1" />
          {MONTHS.map((m) => {
            const on = selected.includes(m);
            return (
              <button key={m} type="button" onClick={() => toggle(m)} className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] ${on ? "bg-[#C94C1E]/5 text-[#C94C1E] font-semibold" : "text-slate-700 hover:bg-slate-50"}`}>
                {m} {on && <Check size={14} className="text-[#C94C1E]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
