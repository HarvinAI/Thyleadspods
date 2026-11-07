"use client";

import type { ReactNode } from "react";
import { cx } from "@/components/enterprise/head/kit";

export const BOX = "bg-white border border-slate-200 rounded-lg min-w-0";
export const FIELD = "h-8 px-2.5 rounded-md border border-slate-200 bg-white text-[12.5px] text-slate-700 focus:outline-none focus:border-slate-400";
export const BTN = "inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:pointer-events-none";
export const BTN_PRIMARY = "inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[var(--primary)] text-white text-[12.5px] font-medium hover:opacity-90 disabled:opacity-50 disabled:pointer-events-none";

export function Section({ title, meta, action, children, className, flush }: {
  title: string; meta?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={cx(BOX, "flex flex-col", className)}>
      <header className="flex items-center justify-between gap-3 min-h-12 py-2 px-5 border-b border-slate-200 flex-wrap">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[14px] font-semibold text-slate-900 truncate">{title}</h2>
          {meta && <span className="text-[12.5px] text-slate-500 truncate">{meta}</span>}
        </div>
        {action && <div className="shrink-0 flex items-center gap-2 flex-wrap">{action}</div>}
      </header>
      <div className={cx("flex-1 min-h-0", !flush && "px-5 py-4")}>{children}</div>
    </section>
  );
}

export function Metrics({ items, dim }: { items: Array<{ label: string; value: ReactNode; sub?: ReactNode }>; dim?: boolean }) {
  const cols = items.length >= 5 ? "@min-[860px]:grid-cols-5" : "@min-[640px]:grid-cols-4";
  return (
    <div className={cx("grid grid-cols-2 gap-px rounded-lg overflow-hidden border border-slate-200 bg-slate-200", cols, dim && "opacity-60")}>
      {items.map((m) => (
        <div key={m.label} className="bg-white px-5 py-4 min-w-0">
          <p className="text-[12.5px] text-slate-500 truncate">{m.label}</p>
          <p className="mt-1.5 text-[24px] leading-none font-semibold text-slate-900 tabular-nums tracking-tight truncate">{m.value}</p>
          {m.sub && <p className="mt-2 text-[12px] text-slate-500 truncate">{m.sub}</p>}
        </div>
      ))}
    </div>
  );
}

export function Switch<T extends string>({ options, value, onChange }: { options: Array<{ key: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex items-center h-8 p-0.5 rounded-md border border-slate-200 bg-slate-50">
      {options.map((o) => (
        <button key={o.key} type="button" onClick={() => onChange(o.key)} aria-pressed={value === o.key}
          className={cx("h-full px-3 rounded-[5px] text-[12.5px] whitespace-nowrap",
            value === o.key ? "bg-white text-slate-900 font-medium shadow-[0_0_0_1px_var(--color-slate-200)]" : "text-slate-500 hover:text-slate-900")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "good"; children: ReactNode }) {
  const cls = {
    info: "border-slate-200 bg-slate-50 text-slate-600",
    warn: "border-amber-200 bg-amber-50 text-amber-800",
    error: "border-rose-200 bg-rose-50 text-rose-700",
    good: "border-emerald-200 bg-emerald-50 text-emerald-800",
  }[tone];
  return <div className={cx("rounded-md border px-3.5 py-2.5 text-[12.5px]", cls)}>{children}</div>;
}

export function Dot({ className }: { className: string }) {
  return <span className={cx("inline-block w-1.5 h-1.5 rounded-full shrink-0", className)} />;
}
