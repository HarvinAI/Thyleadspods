"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { TONE, cx, type Tone, Delta } from "@/components/enterprise/head/kit";

export function StatTile({ icon: Icon, tone, label, value, sub, delta, onClick, active }: {
  icon: LucideIcon; tone: Tone; label: ReactNode; value: ReactNode; sub?: ReactNode;
  delta?: { value: number; suffix?: string; plain?: string; invert?: boolean }; onClick?: () => void; active?: boolean;
}) {
  const body = (
    <div className="flex items-start gap-3">
      <span className={cx("hidden @min-[175px]:grid w-11 h-11 rounded-xl place-items-center shrink-0", TONE[tone].bg, TONE[tone].fg)}>
        <Icon size={20} strokeWidth={1.8} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] text-slate-600 leading-tight">{label}</p>
        <p className="text-[22px] leading-tight font-bold text-slate-900 tracking-tight mt-0.5 truncate">{value}</p>
        {delta ? <Delta {...delta} /> : sub ? <p className="text-[11.5px] text-slate-500 leading-snug">{sub}</p> : null}
      </div>
    </div>
  );
  const cls = cx(
    "@container block w-full min-w-0 text-left bg-white rounded-2xl border px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
    active ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)]" : "border-slate-200/80",
    onClick && "hover:border-slate-300 transition-colors",
  );
  return onClick ? <button type="button" onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}

export function ProgressLine({ value, max, color = "#22C55E" }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="w-28">
      <p className="text-[12.5px] text-slate-700 tabular-nums">{value} / {max}</p>
      <div className="h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}
