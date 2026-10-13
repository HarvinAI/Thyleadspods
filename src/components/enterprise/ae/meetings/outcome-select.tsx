"use client";

import { useRef, useState } from "react";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Portal } from "@/components/enterprise/sdr/meetings/ui";
import { OUTCOME_TEXT, OUTCOME_TONE } from "@/components/enterprise/ae/ae-ui";

export const OUTCOME_KEYS = ["qualified", "not_qualified", "follow_up", "disqualified", "no_show"];

const PILL: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-700 border-emerald-200",
  red: "bg-rose-50 text-rose-700 border-rose-200",
  amber: "bg-amber-50 text-amber-700 border-amber-200",
  slate: "bg-slate-100 text-slate-600 border-slate-200",
};

const DOT: Record<string, string> = { green: "bg-emerald-500", red: "bg-rose-500", amber: "bg-amber-500", slate: "bg-slate-400" };

export function outcomePill(outcome: string): string {
  return PILL[OUTCOME_TONE[outcome] || "slate"] || PILL.slate;
}

export default function OutcomeSelect({ value, onChange, busy }: { value: string; onChange: (v: string) => void; busy?: boolean }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const open = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const up = r.bottom + 230 > window.innerHeight;
    setPos({ top: up ? r.top - 226 : r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 200)) });
  };
  return (
    <span onClick={(e) => e.stopPropagation()} className="inline-block">
      <button ref={btn} type="button" disabled={busy} onClick={() => (pos ? setPos(null) : open())}
        className={cx("inline-flex items-center gap-1.5 h-8 pl-3 pr-2 rounded-lg border text-[12.5px] font-semibold transition-colors",
          value ? outcomePill(value) : "bg-white text-slate-500 border-dashed border-slate-300 hover:border-slate-400")}>
        {busy ? <Loader2 size={13} className="animate-spin" /> : null}
        {value ? OUTCOME_TEXT[value] || value : "Set outcome"}
        <ChevronDown size={13} className="opacity-70" />
      </button>
      {pos && (
        <Portal>
          <div className="fixed inset-0 z-[95]" onClick={() => setPos(null)} />
          <div className="fixed z-[96] w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5" style={{ top: pos.top, left: pos.left }}>
            {OUTCOME_KEYS.map((k) => (
              <button key={k} type="button" onClick={() => { setPos(null); if (k !== value) onChange(k); }}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-[13px] text-left text-slate-700 hover:bg-slate-50">
                <span className="inline-flex items-center gap-2">
                  <span className={cx("w-2 h-2 rounded-full", DOT[OUTCOME_TONE[k] || "slate"] || DOT.slate)} />
                  {OUTCOME_TEXT[k]}
                </span>
                {k === value && <Check size={14} className="text-[#C94C1E]" />}
              </button>
            ))}
            {value && (
              <button type="button" onClick={() => { setPos(null); onChange(""); }}
                className="w-full px-3.5 py-2 mt-1 border-t border-slate-100 text-[12.5px] text-left text-slate-500 hover:bg-slate-50">Clear outcome</button>
            )}
          </div>
        </Portal>
      )}
    </span>
  );
}
